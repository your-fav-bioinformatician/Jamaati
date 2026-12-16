# Jamaati

Bilingual (Arabic/English, RTL-first) university major and career recommendation platform built for Iraqi students, combining an adaptive vector-based quiz with a majors search engine, localized careers catalog, and guidance articles.

> **Looking for Maintainers & Contributors:** The developer is actively looking for maintainers and contributors to help grow, maintain, and evolve Jamaati. See [Contributing & Maintainers](https://www.google.com/search?q=%23contributing--maintainers) below to get involved.

## Features

* **Adaptive Vector Quiz:** Recommends university majors using 768-dimensional unit-length vector search (`RediSearch` FLAT inner-product indexes), filtering by high school track, GPA, and gender eligibility, factoring in MBTI, and running a 4-stage final ranking pipeline across PostgreSQL, MongoDB, and Redis
* **Majors Search (`/majors`):** Multi-filter department search supporting cross-language text queries, tags, MBTI, high school track, GPA, and 100 km Haversine geolocation proximity
* **Careers Catalog (`/catalog`):** Searchable, branch-filterable career directory featuring 3-tier monthly salary tables (Iraq vs. abroad in IQD), skills, workplaces, MBTI matches, and linked majors
* **Guidance Articles (`/articles`):** Markdown-rendered bilingual articles with search filtering and automatic cross-language redirection on language switch
* **Bilingual & Theme-Ready UI:** Defaults to Arabic (RTL) with seamless English switching, light/dark/system theme tokens, and 1-hour sliding session persistence synced across browser tabs



## Tech Stack

* **Backend:** Python, FastAPI, MongoDB (`AsyncMongoClient`), Redis (`RedisJSON` + `RediSearch`), PostgreSQL
* **Frontend:** React, Vite, React Router, `react-markdown`, CSS custom properties



## Project Structure

* `app/` — FastAPI entry point (`main.py`), environment/CORS config, dependency singletons, Pydantic schemas, Mongo-to-RedisJSON startup sync, and in-memory TTL `SessionManager`
* `api/` — REST routers for the adaptive quiz (`/init`, `/next_q`, `/answer`), `/majors`, `/catalog`, `/articles`, and `/health`
* `engine/` — Adaptive user vector traversal (`user_vector_generator.py`) and 4-stage ranking pipeline (`final_rank.py`)
* `helpers/` — Bilingual localization, error handling, ID normalization, MongoDB aggregation, RediSearch, and vector utilities
* `front/` — React (Vite) SPA organized by feature (`quiz/`, `results/`, `search/`, `catalog/`, `articles/`, `feedback/`, `session/`, `i18n/`, `shell/`, `theme/`)



## Configuration & Running Locally

Configure the backend `.env` file and optional frontend environment variable:

| Variable | Scope | Description |
| --- | --- | --- |
| `MONGO_CONN_STR` / `MONGO_DB_NAME` | Backend | MongoDB connection string and database name (source of truth for vectors, majors, catalog, articles, and user data) |
| `REDIS_URL` | Backend | Redis instance with RedisJSON and RediSearch enabled |
| `PG_CONN_STR` / `PG_DB_NAME` | Backend | PostgreSQL connection string and database name for final ranking |
| `CORS_ORIGINS` | Backend | Allowed origins (defaults to `*`; Vite dev/preview localhost origins are permitted automatically) |
| `LOG_LEVEL` | Backend | Logging verbosity (defaults to `INFO`) |
| `VITE_API_BASE` | Frontend | Backend API base URL (defaults to Vite's `/api` proxy) |

On startup, the FastAPI lifespan automatically mirrors MongoDB vector collections into RedisJSON, verifies RediSearch index health (`SCHEMA_VERSION = "6"`), and computes the baseline `major_vectors_mean` vector. Because quiz sessions are stored in an in-process `SessionManager` with a 1-hour sliding TTL, run the backend as a single worker process.

## Contributing & Maintainers

Jamaati is actively seeking **maintainers and contributors**. Whether you want to take ownership of a subsystem or submit a small PR, contributions are welcome across:

* **Backend & Infrastructure:** Adding a persistent backend endpoint for the feedback form (currently stored locally in the client session), scaling session storage beyond single-process memory, and expanding automated tests
* **Frontend & UX:** Accessibility improvements, UI refinements, and additional responsive enhancements across RTL/LTR layouts
* **Data & Localization:** Expanding and updating Iraqi university department data, career catalog entries, and bilingual Arabic/English content
* **Documentation & DevOps:** Docker/compose setup, deployment guides, and contributor documentation



To contribute, open an issue to discuss bugs, features, or maintainer interest, or fork the repository and submit a pull request.
