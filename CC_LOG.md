# Conversation Log

> Reconstructed from the active context window.
> Model: `claude-sonnet-4-6` — Session date: 2026-04-02

---

## 1 — Initial Brief

**User:**
> Build a lightweight Django web app for collaborative PDF annotation.
> Use Django, SQLite, Django auth, Django templates, and PDF.js.
> Keep the app simple and local-friendly.
> Support project creation, PDF upload, project membership, text annotations, rectangular region annotations, and JSON/CSV export.
> Avoid heavy frontend frameworks unless necessary. Prefer server-rendered pages plus minimal JavaScript for interactivity.
> Annotation data should be stored in SQLite, not embedded directly in the PDF.
> Use PDF.js with a canvas + text layer + annotation overlay setup to ensure accurate rendering, selectable text, and properly aligned annotations.
>
> Give me a plan.

**Assistant:**
Produced a full implementation plan covering:
- File/folder layout (`pdfannotate/`, `core/`, `templates/`, `static/`)
- Django models: `Project`, `Membership`, `Annotation` (rect coords stored as page-dimension fractions)
- URL routing split into HTML (server-rendered) and JSON (annotation CRUD) endpoints
- `viewer.html` 4-layer stack: canvas → text layer → annotation overlay → draw surface
- `APP_CONFIG` inline script pattern to pass Django context to JS
- PDF.js integration approach using the prebuilt distribution
- JS interaction model: mode state machine (`view` / `text-select` / `rect-draw`)
- 12-step implementation order

---

## 2 — Steps 1–5

**User:**
> Do Step 1-5

**Assistant:**
Implemented steps 1–5:

- **Step 1** — Scaffolded project with `python -m django startproject pdfannotate .` and `startapp core`. Configured `settings.py` (INSTALLED_APPS, TEMPLATES dirs, MEDIA_ROOT, auth redirects, DEFAULT_AUTO_FIELD).
- **Step 2** — Wrote `core/models.py` (`Project`, `Membership`, `Annotation`). Registered all three in `admin.py`.
- **Step 3** — Added `django.contrib.auth.urls` for login/logout. Wrote custom `RegisterView` in `core/auth_urls.py` using `UserCreationForm`. Created `base.html`, `login.html`, `register.html`.
- **Step 4** — Wrote `project_list`, `project_create`, `project_detail`, `project_delete` views and templates. PDF upload handled via `ProjectCreateForm` (FileField).
- **Step 5** — Wrote `project_settings` and `remove_member` views. `InviteMemberForm` resolves username → User in `clean()`. Access control via `get_project_for_user()` helper.

Also pre-registered all Step 6–11 URLs in `core/urls.py` and added stub views (`viewer`, `annotation_list`, `annotation_create`, `annotation_delete`, `export_json`, `export_csv`) so the server would start cleanly. Created placeholder `viewer.html`.

Ran `makemigrations` + `migrate`. `python manage.py check` passed with 0 issues.

---

## 3 — Interruption

**User:**
> *(session interrupted)*

**User:**
> continue

**Assistant:**
Noted the session was interrupted mid-step. Summarised current status:
- Steps 1–5 complete; migrations applied.
- Duplicate `require_POST` import needed cleaning.
- Stub views for 6 pre-registered URLs needed adding before server would start.
- Steps 6–12 not yet started.

---

## 4 — Pre-flight Check

**User:**
> can i test you up to step 5?

**Assistant:**
Explained the server would not start yet because `urls.py` already referenced 6 views (`viewer`, `annotation_list`, etc.) that didn't exist in `views.py`. Fixed the duplicate import, added all stub views and the placeholder `viewer.html`, then ran migrations. `manage.py check` passed. Confirmed the app was now fully testable for steps 1–5.

---

## 5 — Status Check

**User:**
> where are you now

**Assistant:**
Gave a clear status table:
- Steps 1–5: complete (server starts, auth/project/membership all functional).
- Step 7 (annotation backend) and Step 11 (export views): already implemented as stubs during steps 1–5 cleanup.
- Steps 6, 8, 9, 10, 12: not yet done (PDF.js viewer, annotation UI, sidebar, CSS polish).

---

## 6 — Steps 6–9

**User:**
> do step 6 - 9

**Assistant:**
- **Step 6** — Detected Node 24 / npm 11 available. Installed `pdfjs-dist` via npm → discovered it was version **5.6.205** (ES module only, `.mjs` files). Copied `pdf.min.mjs`, `pdf.worker.min.mjs`, `pdf_viewer.css` into `static/js/pdfjs/`.

  Built full `viewer.html` with the 4-layer stack and `APP_CONFIG` inline script. Loaded `viewer.js` as `type="module"`.

- **Steps 7 (backend already done) / 8 (rect) / 9 (text)** — Wrote complete `viewer.js` as an ES module:
  - `init()` → `pdfjsLib.getDocument()` → `renderPage()`
  - `TextLayer` (PDF.js 5 API) for text layer rendering
  - Mode state machine with `setMode()` / `resetMode()`
  - Rect draw: `mousedown/mousemove/mouseup` on `#draw-surface`, converts pixels → page-dimension fractions
  - Text select: `mouseup` on `document`, captures `window.getSelection()` + span indices for offset tracking
  - `fetchAndRenderAnnotations()` → renders rect overlays and text highlights onto `#annotation-overlay`
  - `renderSidebar()` with per-annotation delete buttons (owner or author may delete)

  Wrote `viewer.css` with layer stacking, toolbar layout, sidebar, annotation cards, and form styles. Fixed `base.html` to support a `{% block main_class %}` override so the viewer can go full-bleed.

---

## 7 — Bug: PDF Not Rendering

**User:**
> *(shared screenshot showing blank gray canvas, page count showing "1 / ?")*

**Assistant:**
Diagnosed the root cause:

```
python -c "import mimetypes; print(mimetypes.guess_type('test.mjs'))"
# → ('text/plain', None)
```

On Windows, Python's `mimetypes` module does not know `.mjs`. Django's dev server uses `mimetypes` to set `Content-Type` headers, so `pdf.min.mjs` and `pdf.worker.min.mjs` were being served as `text/plain`. Chrome/Edge enforce strict MIME type checking for ES modules and silently refuse to execute anything that isn't `text/javascript` or `application/javascript` — so PDF.js never initialised.

**Fix:**
```python
# pdfannotate/settings.py
import mimetypes
mimetypes.add_type('application/javascript', '.mjs')
```

---

## 8 — Bug: `renderTextLayer is not a function` + Text Annotation Broken

**User:**
> Failed to load PDF: pdfjsLib.renderTextLayer is not a function
> also text annotation doesn't work

**Assistant:**
Investigated PDF.js 5 exports:

```
node -e "... Object.keys(m).filter(k => k.toLowerCase().includes('text'))"
# → ['TextLayer', 'TextLayerImages', 'noContextMenu', 'renderRichText']
```

**Finding:** PDF.js 5 removed `renderTextLayer()` entirely. It was replaced by a `TextLayer` class with constructor `{ textContentSource, container, viewport }` and an async `.render()` method.

**Fix 1 — text layer rendering:**
```js
// Before (PDF.js 3/4):
await pdfjsLib.renderTextLayer({ textContentSource, container, viewport }).promise;

// After (PDF.js 5):
const tl = new pdfjsLib.TextLayer({ textContentSource: textContent, container: textLayerDiv, viewport });
await tl.render();
```

**Fix 2 — text annotation not firing:**
The `mouseup` listener was attached to `textLayerDiv`. When pointer-events are `none` (default state), mouse events don't reach that element. Moved the listener to `document` so it fires regardless of which element the pointer is over when the mouse is released.

**Fix 3 — z-index stacking:**
`pdf_viewer.css` sets `.textLayer { z-index: 0 }`. Added explicit overrides:
```css
#pdf-text-layer    { z-index: 2 !important; }
#annotation-overlay { z-index: 3; }
#draw-surface       { z-index: 4; }
```

---

## 9 — Finish Everything

**User:**
> finish everything

**Assistant:**
Completed all remaining work:

- **`import json`** moved from inside `annotation_create` view to the top of `views.py`.
- **Delete URL** removed hardcoded string from `viewer.js`; passed `deleteBaseUrl` via `APP_CONFIG` using Django's `{% url %}` tag.
- **`requirements.txt`** created (`Django>=6.0,<7.0`).
- **Loading spinner** added to `viewer.html` — shown while PDF loads, hidden once first page renders. `#viewer-container` starts hidden and is revealed after successful render.
- **Nav buttons disabled** during page render (`state.rendering` guard + `btn.disabled`).
- **CSS polish:**
  - Project cards: hover border + shadow transition
  - `input[type="file"]`: corrected padding
  - Spinner keyframe animation
  - Disabled button opacity + `not-allowed` cursor

---

## 10 — README

**User:**
> can you create a README on how to deploy this

**Assistant:**
Created `README.md` covering:
- Feature list
- Requirements table (Python 3.10+, Django 6.x)
- Local setup (6 steps: clone → venv → pip → migrate → optional superuser → runserver)
- Usage walkthrough
- Project structure map
- Production deployment: Gunicorn systemd service + Nginx config + Let's Encrypt HTTPS
- Optional `.env` / `python-dotenv` hardening
- Operational notes: PDF backups, SQLite scaling limits, PDF.js upgrade path

---

## 11 — This Log

**User:**
> Can you create a CC_LOG.md that contains our entire conversation history? I think there should be a log somewhere, right?

**Assistant:**
Clarified there is no log file on disk — the conversation only exists in the active context window. Offered a choice between a structured development log or a transcript-style reconstruction.

**User:**
> ok, only the context window. but format it so that it's clear in the md file

**Assistant:**
Created this file.
