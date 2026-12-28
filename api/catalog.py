"""
Catalog of careers. Translatable fields hold English in `X` and Arabic in `X_ar` (name,
description, stability, branch, skills_set, workplaces); the others (salaries, mbti_types,
related_majors) are language-neutral.

Every endpoint takes `?lang=en|ar` (default en) and returns one language under the plain
field names.
"""
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pymongo.asynchronous.database import AsyncDatabase

from app import config, deps
from app.models import BranchRequest, SearchRequest
from helpers.bilingual import Lang, LangQuery, bilingual_projection, localize
from helpers.mongo import text_match_expr, to_json
from helpers.tags_ar import translate_tag

router = APIRouter(prefix="/catalog")

TITLE_FIELDS = ("name", "stability", "salary", "branch")
FILTER_PROJECTION = {
    "_id": 0,
    "branch": 1,
    "branch_ar": 1,
    "stability": 1,
    "stability_ar": 1,
    "salary_iraq": 1,
    "skills_set": 1,
    "skills_set_ar": 1,
    "workplaces": 1,
    "workplaces_ar": 1,
    "mbti_types": 1,
    "related_majors": 1,
}
INCOME_RANGES = {
    "low": {"$lt": 1_200_000},
    "medium": {"$gte": 1_200_000, "$lt": 2_200_000},
    "high": {"$gte": 2_200_000},
}
INCOME_ORDER = ("low", "medium", "high")
STABILITY_ORDER = {"high": 0, "steady": 1, "selective": 2}


def _render(doc: dict, lang: Lang) -> dict:
    return to_json(localize(doc, lang))


def _catalog(db: AsyncDatabase):
    return db[config.CATALOG_COLLECTION]


def _majors(db: AsyncDatabase):
    return db[config.MAJORS_INFO_COLLECTION]


def _income_tier(salary: Any) -> str | None:
    if not isinstance(salary, (int, float)):
        return None
    if salary < 1_200_000:
        return "low"
    if salary < 2_200_000:
        return "medium"
    return "high"


def _localized_options(mapping: dict[str, str | None], lang: Lang,
                       order: dict[str, int] | None = None) -> list[dict]:
    items = [
        {"value": en, "label": ar if (lang == "ar" and ar) else en}
        for en, ar in mapping.items()
    ]
    if order is not None:
        return sorted(items, key=lambda o: (order.get(o["value"], len(order)), o["label"].casefold()))
    return sorted(items, key=lambda o: o["label"].casefold())


async def _compute_filters(req: SearchRequest, lang: Lang, db: AsyncDatabase) -> dict:
    """Distinct localized options for each filter, narrowed by every other active filter."""
    base_match: dict = {}
    if req.query and req.query.strip():
        expr = text_match_expr(req.query)
        if expr is not None:
            base_match = {"$expr": expr}

    docs = [doc async for doc in _catalog(db).find(base_match, FILTER_PROJECTION)]

    branch_set = set(req.branches or [])
    stability_val = req.stability or None
    income_val = req.income.strip().lower() if req.income else None
    skill_set = set(req.skills or [])
    mbti_val = req.mbti or None
    workplace_set = set(req.workplaces or [])
    interest_dept_ids: set[int] | None = None
    if req.interests:
        major_cursor = _majors(db).find({"tags": {"$in": req.interests}}, {"_id": 0, "dept_id": 1})
        interest_dept_ids = {
            doc["dept_id"] async for doc in major_cursor if isinstance(doc.get("dept_id"), int)
        }

    def matches(doc: dict, exclude: str | None = None) -> bool:
        if exclude != "branches" and branch_set:
            if doc.get("branch") not in branch_set and doc.get("branch_ar") not in branch_set:
                return False
        if exclude != "stability" and stability_val:
            if doc.get("stability") != stability_val and doc.get("stability_ar") != stability_val:
                return False
        if exclude != "income" and income_val:
            if income_val not in INCOME_RANGES or _income_tier(doc.get("salary_iraq")) != income_val:
                return False
        if exclude != "skills" and skill_set:
            vals = set(doc.get("skills_set") or []) | set(doc.get("skills_set_ar") or [])
            if not (vals & skill_set):
                return False
        if exclude != "mbti" and mbti_val:
            if mbti_val not in (doc.get("mbti_types") or []):
                return False
        if exclude != "workplaces" and workplace_set:
            vals = set(doc.get("workplaces") or []) | set(doc.get("workplaces_ar") or [])
            if not (vals & workplace_set):
                return False
        if exclude != "interests" and interest_dept_ids is not None:
            if not any(d in interest_dept_ids for d in (doc.get("related_majors") or [])):
                return False
        return True

    branches: dict[str, str | None] = {}
    for doc in docs:
        if not matches(doc, exclude="branches"):
            continue
        branch = doc.get("branch")
        if isinstance(branch, str) and branch:
            branches[branch] = doc.get("branch_ar") or branches.get(branch)

    stabilities: dict[str, str | None] = {}
    for doc in docs:
        if not matches(doc, exclude="stability"):
            continue
        stability = doc.get("stability")
        if isinstance(stability, str) and stability:
            stabilities[stability] = doc.get("stability_ar") or stabilities.get(stability)

    incomes_present: set[str] = set()
    for doc in docs:
        if not matches(doc, exclude="income"):
            continue
        tier = _income_tier(doc.get("salary_iraq"))
        if tier:
            incomes_present.add(tier)

    skills: dict[str, str | None] = {}
    for doc in docs:
        if not matches(doc, exclude="skills"):
            continue
        en_list = doc.get("skills_set") or []
        ar_list = doc.get("skills_set_ar") or []
        for idx, en_val in enumerate(en_list):
            if isinstance(en_val, str) and en_val:
                ar_val = ar_list[idx] if idx < len(ar_list) and isinstance(ar_list[idx], str) else None
                skills[en_val] = ar_val or skills.get(en_val)

    workplaces: dict[str, str | None] = {}
    for doc in docs:
        if not matches(doc, exclude="workplaces"):
            continue
        en_list = doc.get("workplaces") or []
        ar_list = doc.get("workplaces_ar") or []
        for idx, en_val in enumerate(en_list):
            if isinstance(en_val, str) and en_val:
                ar_val = ar_list[idx] if idx < len(ar_list) and isinstance(ar_list[idx], str) else None
                workplaces[en_val] = ar_val or workplaces.get(en_val)

    mbti_types: set[str] = set()
    for doc in docs:
        if not matches(doc, exclude="mbti"):
            continue
        for mbti in doc.get("mbti_types") or []:
            if isinstance(mbti, str) and mbti:
                mbti_types.add(mbti)

    related_dept_ids: set[int] = set()
    for doc in docs:
        if not matches(doc, exclude="interests"):
            continue
        for dept_id in doc.get("related_majors") or []:
            if isinstance(dept_id, int):
                related_dept_ids.add(dept_id)

    interests: list[dict] = []
    if related_dept_ids:
        raw_tags = await _majors(db).distinct("tags", {"dept_id": {"$in": list(related_dept_ids)}})
        interests = sorted(
            (
                {"value": t, "label": translate_tag(t, lang)}
                for t in raw_tags
                if isinstance(t, str) and t
            ),
            key=lambda o: o["label"].casefold(),
        )

    return {
        "branches": _localized_options(branches, lang),
        "stabilities": _localized_options(stabilities, lang, order=STABILITY_ORDER),
        "incomes": [tier for tier in INCOME_ORDER if tier in incomes_present],
        "skills": _localized_options(skills, lang),
        "workplaces": _localized_options(workplaces, lang),
        "mbti_types": sorted(mbti_types),
        "interests": interests,
    }


@router.get("/titles")
async def get_titles(lang: LangQuery = "en",
                     db: AsyncDatabase = Depends(deps.get_mongo_db)) -> list[dict]:
    """name / stability / salary / branch of every career."""
    cursor = _catalog(db).find({}, bilingual_projection(TITLE_FIELDS))
    return [_render(doc, lang) async for doc in cursor]


@router.get("/branches")
async def get_branches(lang: LangQuery = "en",
                       db: AsyncDatabase = Depends(deps.get_mongo_db)) -> list:
    """The distinct branch names, sorted. A branch with no `branch_ar` on any of its docs
    falls back to the English name."""
    cursor = await _catalog(db).aggregate([
        {"$match": {"branch": {"$ne": None}}},
        {"$group": {"_id": "$branch", "branch_ar": {"$max": "$branch_ar"}}},
    ])
    names = {localize({"branch": g["_id"], "branch_ar": g.get("branch_ar")}, lang)["branch"]
             async for g in cursor}
    return sorted(names)


@router.get("/filters")
async def get_filters(lang: LangQuery = "en",
                      db: AsyncDatabase = Depends(deps.get_mongo_db)) -> dict:
    """All distinct filter options for the catalog screen, localized to `lang`."""
    return await _compute_filters(SearchRequest(), lang, db)


@router.post("/filters")
async def post_filters(req: SearchRequest, lang: LangQuery = "en",
                       db: AsyncDatabase = Depends(deps.get_mongo_db)) -> dict:
    """Distinct filter options narrowed by the currently selected filters."""
    return await _compute_filters(req, lang, db)


@router.post("/search")
async def search_docs(req: SearchRequest, lang: LangQuery = "en",
                      db: AsyncDatabase = Depends(deps.get_mongo_db)) -> list[dict]:
    """Careers matching every given filter (AND). Text and bilingual fields match both
    languages whatever `lang` is; only the returned fields are localized."""
    clauses: list[dict] = []

    if req.query and req.query.strip():
        expr = text_match_expr(req.query)
        if expr is not None:
            clauses.append({"$expr": expr})

    if req.branches:
        clauses.append({"$or": [{"branch": {"$in": req.branches}}, {"branch_ar": {"$in": req.branches}}]})

    if req.stability:
        clauses.append({"$or": [{"stability": req.stability}, {"stability_ar": req.stability}]})

    if req.income:
        salary_filter = INCOME_RANGES.get(req.income.strip().lower())
        if salary_filter is None:
            return []
        clauses.append({"salary_iraq": salary_filter})

    if req.skills:
        clauses.append({"$or": [{"skills_set": {"$in": req.skills}}, {"skills_set_ar": {"$in": req.skills}}]})

    if req.mbti:
        clauses.append({"mbti_types": req.mbti})

    if req.workplaces:
        clauses.append({"$or": [{"workplaces": {"$in": req.workplaces}}, {"workplaces_ar": {"$in": req.workplaces}}]})

    if req.interests:
        major_cursor = _majors(db).find({"tags": {"$in": req.interests}}, {"_id": 0, "dept_id": 1})
        dept_ids = [doc["dept_id"] async for doc in major_cursor if doc.get("dept_id") is not None]
        if not dept_ids:
            return []
        clauses.append({"related_majors": {"$in": dept_ids}})

    if not clauses:
        return []

    match = clauses[0] if len(clauses) == 1 else {"$and": clauses}
    cursor = await _catalog(db).aggregate([{"$match": match}])
    return [_render(doc, lang) async for doc in cursor]


@router.post("/branch")
async def pick_branch(req: BranchRequest, lang: LangQuery = "en",
                      db: AsyncDatabase = Depends(deps.get_mongo_db)) -> list[dict]:
    """Every career of one branch, named in either language."""
    cursor = _catalog(db).find({"$or": [{"branch": req.branch}, {"branch_ar": req.branch}]})
    return [_render(doc, lang) async for doc in cursor]


# keep last: /{doc_id} would otherwise shadow /titles, /branches, and /filters
@router.get("/{doc_id}")
async def pick_doc(doc_id: int, lang: LangQuery = "en",
                   db: AsyncDatabase = Depends(deps.get_mongo_db)) -> dict:
    """Every field of one career."""
    doc = await _catalog(db).find_one({"_id": doc_id})
    if doc is None:
        raise HTTPException(status_code=404, detail="Doc not found")
    return _render(doc, lang)
