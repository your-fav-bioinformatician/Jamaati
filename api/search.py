"""
Majors (departments), from the `majors_info` collection. full_name is Arabic with
full_name_en English; description is English with description_ar Arabic. The other fields
(dept_id, gpa, hs, gender, lat, lon, web, is_private, tags, mbti) are language-neutral.

Every endpoint takes `?lang=en|ar` (default en) and returns one language under the plain field
names. Documents are identified by their dept_id, returned as `id`.
"""
from fastapi import APIRouter, Depends, HTTPException
from pymongo.asynchronous.database import AsyncDatabase

from app import config, deps
from app.models import MajorSearchRequest
from helpers.bilingual import Lang, LangQuery, bilingual_projection, localize
from helpers.mongo import distance_km_expr, text_match_expr, to_json
from helpers.tags_ar import translate_tag

router = APIRouter(prefix="/majors")

TITLE_PROJECTION = {"_id": 0, "dept_id": 1, "hs": 1, "gpa": 1} | bilingual_projection(("full_name",))
JOB_PROJECTION = bilingual_projection(("name",))
MAX_DISTANCE_KM = 100


def _render(doc: dict, lang: Lang) -> dict:
    """One language, JSON-safe; Mongo's ObjectId is dropped and dept_id becomes `id`."""
    doc.pop("_id", None)
    doc["_id"] = doc.pop("dept_id", None)
    rendered = localize(doc, lang)
    if lang == "ar" and isinstance(rendered.get("tags"), list):
        rendered["tags"] = [
            translate_tag(t, lang) if isinstance(t, str) else t
            for t in rendered["tags"]
        ]
    return to_json(rendered)


def _majors(db: AsyncDatabase):
    return db[config.MAJORS_INFO_COLLECTION]


def _catalog(db: AsyncDatabase):
    return db[config.CATALOG_COLLECTION]


async def _job_dept_ids(job_ids: list[int], db: AsyncDatabase) -> list[int]:
    cursor = _catalog(db).find({"_id": {"$in": job_ids}}, {"_id": 0, "related_majors": 1})
    return sorted({
        dept_id
        async for doc in cursor
        for dept_id in (doc.get("related_majors") or [])
        if isinstance(dept_id, int)
    })


def _base_pipeline(req: MajorSearchRequest) -> list[dict]:
    """Pipeline stages for filters that are not themselves facet dropdowns
    (text query, GPA, private toggle, and geolocation)."""
    match: dict = {}
    if req.query and (expr := text_match_expr(req.query)) is not None:
        match["$expr"] = expr
    if req.gpa is not None:
        match["gpa"] = {"$lte": req.gpa}
    if req.is_private is not None:
        match["is_private"] = req.is_private

    pipeline: list[dict] = []
    if req.lat is not None and req.lon is not None:
        match["lat"] = {"$type": "number"}
        match["lon"] = {"$type": "number"}
        pipeline.append({"$match": match})
        pipeline += [
            {"$addFields": {"distance_km": distance_km_expr(req.lat, req.lon)}},
            {"$match": {"distance_km": {"$lte": MAX_DISTANCE_KM}}},
        ]
    elif match:
        pipeline.append({"$match": match})
    return pipeline


async def _compute_filters(req: MajorSearchRequest, lang: Lang, db: AsyncDatabase) -> dict:
    """Distinct localized options for each dropdown, narrowed by every other active filter."""
    job_dept_ids: list[int] | None = None
    if req.jobs:
        job_dept_ids = await _job_dept_ids(req.jobs, db)

    def branch_match(exclude: str) -> list[dict]:
        m: dict = {}
        if exclude != "hs" and req.hs:
            m["hs"] = req.hs
        if exclude != "mbti" and req.mbti:
            m["mbti"] = req.mbti
        if exclude != "tags" and req.tags:
            m["tags"] = {"$in": req.tags}
        if exclude != "jobs" and job_dept_ids is not None:
            m["dept_id"] = {"$in": job_dept_ids}
        return [{"$match": m}] if m else []

    pipeline = _base_pipeline(req) + [{
        "$facet": {
            "hs": branch_match("hs") + [
                {"$unwind": "$hs"},
                {"$group": {"_id": "$hs"}},
            ],
            "mbti": branch_match("mbti") + [
                {"$unwind": "$mbti"},
                {"$group": {"_id": "$mbti"}},
            ],
            "tags": branch_match("tags") + [
                {"$unwind": "$tags"},
                {"$group": {"_id": "$tags"}},
            ],
            "dept_ids": branch_match("jobs") + [
                {"$group": {"_id": "$dept_id"}},
            ],
        },
    }]

    cursor = await _majors(db).aggregate(pipeline)
    docs = [doc async for doc in cursor]
    facets = docs[0] if docs else {}

    hs_values = sorted(
        row["_id"] for row in facets.get("hs", []) if isinstance(row.get("_id"), str) and row["_id"]
    )
    mbti_values = sorted(
        row["_id"] for row in facets.get("mbti", []) if isinstance(row.get("_id"), str) and row["_id"]
    )
    tag_options = sorted(
        (
            {"value": row["_id"], "label": translate_tag(row["_id"], lang)}
            for row in facets.get("tags", [])
            if isinstance(row.get("_id"), str) and row["_id"]
        ),
        key=lambda o: o["label"].casefold(),
    )

    matched_dept_ids = [
        row["_id"] for row in facets.get("dept_ids", []) if isinstance(row.get("_id"), int)
    ]
    jobs: list[dict] = []
    if matched_dept_ids:
        job_cursor = _catalog(db).find(
            {"related_majors": {"$in": matched_dept_ids}},
            JOB_PROJECTION,
        )
        jobs = sorted(
            [to_json(localize(doc, lang)) async for doc in job_cursor],
            key=lambda j: (j.get("name") or "").casefold(),
        )

    return {
        "hs": hs_values,
        "mbti_types": mbti_values,
        "tags": tag_options,
        "jobs": jobs,
    }


@router.post("/search")
async def search(req: MajorSearchRequest, lang: LangQuery = "en",
                 db: AsyncDatabase = Depends(deps.get_mongo_db)) -> list[dict]:
    """The majors matching every given filter. With lat + lon, only those within
    MAX_DISTANCE_KM, closest first, each with a distance_km. The text query matches both
    languages whatever `lang` is."""
    match: dict = {}
    if req.query and (expr := text_match_expr(req.query)) is not None:
        match["$expr"] = expr
    # equality also matches a document whose field is an array containing the value
    if req.tags:
        match["tags"] = {"$in": req.tags}
    if req.mbti:
        match["mbti"] = req.mbti
    if req.hs:
        match["hs"] = req.hs
    if req.gpa is not None:
        match["gpa"] = {"$lte": req.gpa}
    if req.is_private is not None:
        match["is_private"] = req.is_private
    if req.jobs:
        dept_ids = await _job_dept_ids(req.jobs, db)
        if not dept_ids:
            return []
        match["dept_id"] = {"$in": dept_ids}

    pipeline: list[dict] = [{"$match": match}]
    if req.lat is not None and req.lon is not None:
        # documents without numeric coordinates would sort as the closest
        match["lat"] = {"$type": "number"}
        match["lon"] = {"$type": "number"}
        pipeline += [
            {"$addFields": {"distance_km": distance_km_expr(req.lat, req.lon)}},
            {"$match": {"distance_km": {"$lte": MAX_DISTANCE_KM}}},
            {"$sort": {"distance_km": 1}},
        ]

    cursor = await _majors(db).aggregate(pipeline)
    return [_render(doc, lang) async for doc in cursor]


@router.get("/titles")
async def get_titles(lang: LangQuery = "en",
                     db: AsyncDatabase = Depends(deps.get_mongo_db)) -> list[dict]:
    """id / full_name / hs / gpa of every major."""
    cursor = _majors(db).find({}, TITLE_PROJECTION)
    return [_render(doc, lang) async for doc in cursor]


@router.get("/filters")
async def get_filters(lang: LangQuery = "en",
                      db: AsyncDatabase = Depends(deps.get_mongo_db)) -> dict:
    """All distinct filter options for the majors search screen, localized to `lang`."""
    return await _compute_filters(MajorSearchRequest(), lang, db)


@router.post("/filters")
async def post_filters(req: MajorSearchRequest, lang: LangQuery = "en",
                       db: AsyncDatabase = Depends(deps.get_mongo_db)) -> dict:
    """Distinct filter options narrowed by the currently selected filters."""
    return await _compute_filters(req, lang, db)


@router.get("/tags")
async def get_tags(lang: LangQuery = "en",
                   db: AsyncDatabase = Depends(deps.get_mongo_db)) -> list[dict]:
    """Every distinct interest tag, localized with canonical English values."""
    tags = await _majors(db).distinct("tags")
    return sorted(
        (
            {"value": t, "label": translate_tag(t, lang)}
            for t in tags
            if isinstance(t, str) and t
        ),
        key=lambda o: o["label"].casefold(),
    )


@router.get("/jobs")
async def get_jobs(lang: LangQuery = "en",
                   db: AsyncDatabase = Depends(deps.get_mongo_db)) -> list[dict]:
    """id / name of every job linked to at least one major, sorted by name."""
    cursor = _catalog(db).find({"related_majors": {"$exists": True, "$ne": []}}, JOB_PROJECTION)
    jobs = [to_json(localize(doc, lang)) async for doc in cursor]
    return sorted(jobs, key=lambda j: (j.get("name") or "").casefold())


# keep last: /{dept_id} would otherwise shadow /titles, /filters, /tags, and /jobs
@router.get("/{dept_id}")
async def pick_doc(dept_id: int, lang: LangQuery = "en",
                   db: AsyncDatabase = Depends(deps.get_mongo_db)) -> dict:
    """Every field of one major."""
    doc = await _majors(db).find_one({"dept_id": dept_id})
    if doc is None:
        raise HTTPException(status_code=404, detail="Major not found")
    return _render(doc, lang)
