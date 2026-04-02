# PDF Annotate

A lightweight Django web app for collaborative PDF annotation. Upload a PDF, invite teammates, and annotate with text highlights or rectangular regions. All annotation data is stored in SQLite — nothing is written into the PDF itself.

## Features

- Project-based organisation — one PDF per project
- Project membership with owner/member roles
- **Text annotations** — select text in the PDF, add a comment
- **Region annotations** — draw a rectangle over any area, add a comment
- Annotations persist in SQLite and are shared across all project members in real time (on page refresh)
- Export annotations as **JSON** or **CSV**
- Built with Django + PDF.js; no frontend framework required

---

## Requirements

| Dependency | Version |
|---|---|
| Python | 3.10 or newer |
| Django | 6.x |
| Node / npm | Only needed once, to install PDF.js |

> PDF.js static files are already checked into `static/js/pdfjs/` — Node is not required after initial setup.

---

## Local Setup (Development)

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd demo
```

### 2. Create and activate a virtual environment

```bash
# Windows
python -m venv venv
venv\Scripts\activate

# macOS / Linux
python -m venv venv
source venv/bin/activate
```

### 3. Install Python dependencies

```bash
pip install -r requirements.txt
```

### 4. Apply database migrations

```bash
python manage.py migrate
```

### 5. Create a superuser (optional, for admin access)

```bash
python manage.py createsuperuser
```

### 6. Run the development server

```bash
python manage.py runserver
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000) in your browser.

---

## Usage

1. **Register** an account at `/accounts/register/`
2. **Create a project** — give it a name and upload a PDF
3. **Open the viewer** from the project detail page
4. **Annotate**:
   - Click **Text** in the toolbar, select text on the PDF, add a comment
   - Click **Region** in the toolbar, draw a rectangle, add a comment
5. **Invite collaborators** via the project Settings page (they must register first)
6. **Export** annotations from the project detail page (JSON or CSV)

---

## Project Structure

```
demo/
├── manage.py
├── db.sqlite3              # Created automatically on first migrate
├── requirements.txt
├── pdfannotate/            # Django project settings & root URLs
│   ├── settings.py
│   └── urls.py
├── core/                   # All app logic
│   ├── models.py           # Project, Membership, Annotation
│   ├── views.py
│   ├── forms.py
│   ├── urls.py
│   └── auth_urls.py
├── templates/
│   ├── base.html
│   ├── registration/       # login.html, register.html
│   └── core/               # All page templates
├── static/
│   ├── css/
│   │   ├── app.css
│   │   └── viewer.css
│   └── js/
│       ├── viewer.js       # PDF.js integration + annotation logic
│       └── pdfjs/          # PDF.js 5 static files (pre-copied)
└── media/                  # Uploaded PDFs (created automatically)
    └── pdfs/
```

---

## Production Deployment

The development server (`runserver`) is not suitable for production. Below are the steps to deploy on a Linux server (e.g. Ubuntu 22.04) using **Gunicorn** + **Nginx**.

### 1. Install system packages

```bash
sudo apt update
sudo apt install python3 python3-pip python3-venv nginx
```

### 2. Set up the project

```bash
git clone <your-repo-url> /srv/pdfannotate
cd /srv/pdfannotate
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
pip install gunicorn
```

### 3. Configure production settings

Edit `pdfannotate/settings.py`:

```python
DEBUG = False
ALLOWED_HOSTS = ['your-domain.com', 'your-server-ip']

# Generate a new secret key — never reuse the dev key in production
SECRET_KEY = 'replace-with-a-long-random-string'

# Static files root (for Nginx to serve)
STATIC_ROOT = BASE_DIR / 'staticfiles'
```

Generate a secure secret key:

```bash
python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
```

### 4. Collect static files

```bash
python manage.py collectstatic --no-input
python manage.py migrate
```

### 5. Create a Gunicorn systemd service

Create `/etc/systemd/system/pdfannotate.service`:

```ini
[Unit]
Description=PDF Annotate Gunicorn daemon
After=network.target

[Service]
User=www-data
Group=www-data
WorkingDirectory=/srv/pdfannotate
ExecStart=/srv/pdfannotate/venv/bin/gunicorn \
    --workers 3 \
    --bind unix:/srv/pdfannotate/pdfannotate.sock \
    pdfannotate.wsgi:application

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable pdfannotate
sudo systemctl start pdfannotate
```

### 6. Configure Nginx

Create `/etc/nginx/sites-available/pdfannotate`:

```nginx
server {
    listen 80;
    server_name your-domain.com;

    client_max_body_size 50M;   # allow large PDF uploads

    location /static/ {
        alias /srv/pdfannotate/staticfiles/;
    }

    location /media/ {
        alias /srv/pdfannotate/media/;
    }

    location / {
        proxy_pass http://unix:/srv/pdfannotate/pdfannotate.sock;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable the site:

```bash
sudo ln -s /etc/nginx/sites-available/pdfannotate /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### 7. HTTPS with Let's Encrypt (recommended)

```bash
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

---

## Environment Variables (optional hardening)

Instead of editing `settings.py` directly, you can use environment variables. Install `python-dotenv`:

```bash
pip install python-dotenv
```

Create a `.env` file in the project root (never commit this):

```
SECRET_KEY=your-secret-key-here
DEBUG=False
ALLOWED_HOSTS=your-domain.com
```

Then load it at the top of `settings.py`:

```python
from dotenv import load_dotenv
import os
load_dotenv()

SECRET_KEY = os.environ['SECRET_KEY']
DEBUG = os.getenv('DEBUG', 'False') == 'True'
ALLOWED_HOSTS = os.getenv('ALLOWED_HOSTS', '').split(',')
```

---

## Upgrading the Database

After pulling new code that includes model changes:

```bash
source venv/bin/activate
python manage.py migrate
sudo systemctl restart pdfannotate
```

---

## Notes

- **PDF storage**: Uploaded PDFs are stored in `media/pdfs/`. Back this directory up regularly.
- **SQLite**: Fine for small teams (up to ~20 concurrent users). For heavier load, swap in PostgreSQL by changing the `DATABASES` setting and installing `psycopg2`.
- **PDF.js**: The app ships PDF.js 5 static files in `static/js/pdfjs/`. To upgrade, run `npm install pdfjs-dist@latest` and copy `build/pdf.min.mjs`, `build/pdf.worker.min.mjs`, and `web/pdf_viewer.css` back into `static/js/pdfjs/`.
