# Relate

A lightweight CRM application built with a Classic ASP backend and a React frontend, powered by the [ASPPY](https://github.com/PieterCooreman/ASPPY) runtime.

**Demo:** [relate.quickersite.com](https://relate.quickersite.com) — Login with `admin` / `admin123!`

## Features

### Contacts & Companies
- Full CRUD for contacts and companies
- Company autocomplete when creating/editing contacts
- Clickable phone (tel:), email (mailto:), and website links
- Duplicate detection on contact creation (email/phone)
- CSV import and export
- Company filter on contacts list

### Deals Pipeline
- Kanban drag-and-drop view by stage (Lead, Proposal, Negotiation, Won, Lost)
- Table view with sorting, searching, and pagination
- Company and contact autocomplete in deal forms
- Stage filter

### Tasks
- Create, edit, complete, and delete tasks
- Assign tasks to users
- Filter by active, completed, or all
- CSV export

### Dashboard
- Pipeline bar chart and won/lost pie chart (SVG)
- Key stats (contacts, deals, total value, companies)
- Recent activity timeline

### Activity & Email Logging
- Log calls, emails, notes, meetings, and tasks per contact
- Email log with incoming/outgoing direction
- Mailto links for quick email sending

### Searchable Selects
- Custom searchable dropdown components for contacts, companies, and users
- Keyboard navigation (arrow keys, enter, escape)
- Type-to-filter with instant results

### Global Search
- Sidebar search across contacts, companies, and deals
- Debounced input with instant results
- Click-through to detail pages

### Detail Pages
- Full-page contact and company views
- Related deals, activities, emails, and tasks
- Inline editing and creation of related records
- Cross-navigation between contacts and companies

### Audit Log
- Admin-only audit trail of all entity changes

### Security
- bcrypt password hashing
- Cookie-based sessions with CSRF tokens
- Brute force rate limiting (5 attempts / 15 minutes)
- SQL injection protection via parameterized queries
- XSS protection via Content-Type headers and React escaping

### User Roles
- **Admin**: Full access including user management and audit log
- **User**: Access to contacts, companies, deals, tasks, and own profile

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18 (via CDN), vanilla JS (no build step) |
| Backend | Classic ASP (VBScript) |
| Runtime | [ASPPY](https://github.com/PieterCooreman/ASPPY) — Python-based Classic ASP engine |
| Database | SQLite |
| Password Hashing | bcrypt (via ASPPY.crypto) |
| JSON Encoding | ASPPY.json |

## Prerequisites

- **Python 3.x**
- **ASPPY** — Clone from [github.com/PieterCooreman/ASPPY](https://github.com/PieterCooreman/ASPPY) into the `ASPPY/` directory

## Getting Started

1. Clone this repository:
   ```
   git clone https://github.com/PieterCooreman/relate.git
   cd relate
   ```

2. Clone ASPPY into the project:
   ```
   git clone https://github.com/PieterCooreman/ASPPY.git ASPPY
   ```

3. Seed the database:
   ```
   python seed.py
   ```

4. Start the server:
   ```
   python ASPPY/server.py 0.0.0.0 8080 www
   ```

5. Open [http://localhost:8080](http://localhost:8080) in your browser.

## Default Credentials

| Username | Password | Role |
|----------|----------|------|
| `admin` | `admin123!` | Admin |
| `sales` | `admin` | User |

## Project Structure

```
├── ASPPY/              # ASPPY runtime (cloned separately)
├── www/
│   ├── index.html      # Entry point
│   ├── script.js       # React application (~1750 lines)
│   ├── style.css       # All styles
│   └── api.asp         # Backend API (single ASP file, ~1320 lines)
├── seed.py             # Database seeder (200 companies, 1000 contacts, etc.)
└── README.md
```

## API

All endpoints are served through `api.asp` via query string routing (`?action=<action>`).

| Action | Method | Auth | CSRF | Description |
|--------|--------|------|------|-------------|
| `login` | POST | — | — | Authenticate user |
| `logout` | POST | Yes | Yes | Destroy session |
| `checkauth` | GET | — | — | Check current session |
| `dashboard` | GET | Yes | — | Dashboard stats |
| `list_contacts` | GET | Yes | — | List all contacts |
| `get_contact` | GET | Yes | — | Get single contact |
| `add_contact` | POST | Yes | Yes | Create contact |
| `update_contact` | POST | Yes | Yes | Update contact |
| `delete_contact` | POST | Yes | Yes | Delete contact |
| `list_companies` | GET | Yes | — | List all companies |
| `add_company` | POST | Yes | Yes | Create company |
| `update_company` | POST | Yes | Yes | Update company |
| `delete_company` | POST | Yes | Yes | Delete company |
| `list_deals` | GET | Yes | — | List all deals |
| `add_deal` | POST | Yes | Yes | Create deal |
| `update_deal` | POST | Yes | Yes | Update deal |
| `delete_deal` | POST | Yes | Yes | Delete deal |
| `list_activities` | GET | Yes | — | List activities |
| `add_activity` | POST | Yes | Yes | Create activity |
| `delete_activity` | POST | Yes | Yes | Delete activity |
| `list_emails` | GET | Yes | — | List emails |
| `add_email` | POST | Yes | Yes | Log email |
| `delete_email` | POST | Yes | Yes | Delete email |
| `list_tasks` | GET | Yes | — | List tasks |
| `add_task` | POST | Yes | Yes | Create task |
| `update_task` | POST | Yes | Yes | Update/toggle task |
| `delete_task` | POST | Yes | Yes | Delete task |
| `list_users` | GET | Yes | — | List users |
| `add_user` | POST | Admin | Yes | Create user |
| `update_user` | POST | Admin | Yes | Update user |
| `delete_user` | POST | Admin | Yes | Delete user |
| `list_audit` | GET | Admin | — | Audit log |
| `search` | GET | Yes | — | Global search |
| `check_duplicates` | POST | Yes | Yes | Check for duplicate contacts |
