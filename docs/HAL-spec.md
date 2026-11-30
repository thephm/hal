# HAL: Reverse-Engineered Specification

_Paths shown without a folder prefix (for example `admin/permissions.php`) are in the legacy people module._

_Derived from the PHP source in `common/`, `hal/`, the people module, `css/`, `js/`, `docs/` and the MariaDB data folder `mysql/`, as of 2026-11-29. Written as the baseline for a rebuild in TypeScript on MongoDB Atlas, hosted on Render._

---

## 1. What HAL is

HAL is a single-tenant, server-rendered PHP web application with three parts:

| Layer | Folder | Origin | Purpose |
|---|---|---|---|
| **People** | people module + `common/` | ~2004 | A personal/professional **relationship manager** (an "ego social network" CRM): people, organizations, how people are related, work history, interests, life events, follow-ups. |
| **HAL** | `hal/` | ~2012 | **Project portfolio and delivery tracking** built on top of the people and organization data: projects, rosters, milestones, Kanban boards, RAID items, status reports, budgets, department/product impact, product catalogue. |
| **Common framework** | `common/` | both | Home-grown ORM ("Asset" supertype + DAO/EAO), security (users, roles, permissions, audit), UI widget library, Google Drive/Sheets helpers, email, fuzzy dates. |

The name comes from HAL 9000: "he knows everything going on in your projects." Deployments targeted at least three organizations, each with its own `customsettings*.php` variant. The production host is hard-coded in the code.

UI languages: **English and French**. Every label is a numeric string id in `ui/strings.php` (~100 KB, people module) and `hal/ui/strings.php` (~94 KB). The time zone is hard-coded to `America/Toronto`.

---

## 2. Users and roles

### 2.1 Security roles (system-wide, `security_role`)
Each user has exactly one security role. IDs are hard-coded in `customsettings.php`:

| Constant | Role | Notes |
|---|---|---|
| `SECURITY_ROLE_GUEST` | Guest | read-mostly |
| `SECURITY_ROLE_TEAM_MEMBER` | Team member | |
| `SECURITY_ROLE_PROJECT_MANAGER` | Project manager | |
| `SECURITY_ROLE_ORGANIZATION_ADMIN` | Org admin | treated as full admin by `Authorize::isAdmin()` |
| `SECURITY_ROLE_ADMIN` | System admin | full access |

The `permission` table grants **create / read / update / delete per (security role × asset type)**. It is edited in **Admin → Permissions** (`admin/permissions.php`).

### 2.2 Project roles (per project, `asset_role` + `persona`)
People are placed on a project **roster** as a *Persona*, which has a project role (an `asset_role` such as Project Manager, Exec Sponsor or Product Owner). The role IDs `ASSET_ROLE_PROJECT_MANAGER`, `ASSET_ROLE_EXEC_SPONSOR` and `ASSET_ROLE_PRODUCT_OWNER` are hard-coded in settings and drive what the dashboard shows. One persona can be flagged **primary role**. The primary Project Manager gets elevated rights on that project.

Persona state: Unknown, **Active**, **Future** or **Alumni**.

### 2.3 Authorization rules (`common/security/authorize.php`)
- **Admin** (system or org): can do everything.
- **Read**: requires the asset-type READ permission. If the asset belongs to a project whose visibility is `PROJECT`, the user must also be on that project's roster.
- **Update**: allowed for an admin or the **primary PM of the asset's project**. Otherwise it needs the type UPDATE permission, plus roster membership if the asset is on a project.
- **Create on a project**: allowed for an admin. The primary PM can always create Queues, Boards, Personas and ProjectBudgets. Anyone else needs to be on the roster and hold the type CREATE permission.
- **Delete**: allowed for an admin or the primary PM of the project. Otherwise the user must be the **creator** and hold the type DELETE permission. Anyone can delete their own Star.
- **Asset visibility** values: `NOT_SPECIFIED 0`, `ADMIN 1`, `PRIVATE 3` (owner only), `PROJECT 5`, `ORGANIZATION 7`, `PUBLIC 99`.

### 2.4 Authentication (`common/security/authenticate.php`, `user.php`)
- Uses **HTTP Basic Auth** (`PHP_AUTH_USER` / `PHP_AUTH_PW`) and a PHP session.
- Passwords are stored as `crypt(password, username)`, so the salt is the user name (legacy DES/standard crypt).
- Passwords **expire after 30 days** (`PASSWORD_LIFE`). An expired password forces the "edit user" dialog.
- Password rule (`PASSWORD_REGEX`): at least 8 characters, with a lowercase letter, an uppercase letter and a digit or symbol.
- Each user has a recovery question and answer, an `enabled` flag, a language (`en`/`fr`), a link to a Person (`subject_id`) and a security role.

---

## 3. Core architectural pattern: everything is an "Asset"

This is the single most important thing to understand for migration.

- The `asset` table is a **supertype** for every business object. It holds `asset_id`, `asset_type_id`, created by/on, owner and owner-assigned-on, modified by/on, and `visibility`.
- Every concrete table (project, item, person, …) uses the **same id value** as its row in `asset`. This is class-table inheritance. Creating any object first `INSERT`s into `asset`, then takes `mysqli_insert_id()` as the new object's id.
- Because all ids are globally unique, the generic tables (`comment`, `starred_asset`, `asset_impact`, `asset_parent_child`, `dashboard_item`, `audit`, `persona`) can point at **any** object with a single `*_asset_id`.
- Each class has three parts:
  - **Model** (`Project`): getters and setters, `toArray`/`toJSON`/`toXML`, validation.
  - **DAO** (`ProjectDAO`): builds SQL from a `DbTable` column map.
  - **EAO** ("environment access object", `ProjectEAO`): fills the model from `$_GET`/`$_POST` through `getVar()`. Field names carry a qualifier suffix, so one form can hold several objects.
- `*Collection` classes load lists through a `FilterCollection` (EXACT / LIKE / STARTS_WITH / IN / NOT NULL / NOT EQUAL, combined with AND/OR) and `OrderBy`.
- `AssetCreator` builds an object from a numeric asset type id. This powers the generic endpoints `save.php`, `savefield.php` and `get.php`.
- Every create, update and delete writes an `AuditItem` (who, asset, activity, timestamp, IP, optional data).

### 3.1 Asset type registry

| id | type | id | type | id | type |
|---|---|---|---|---|---|
| 1 | Address | 30 | Person | 106 | Item |
| 4 | Region | 31 | Department | 107 | DashboardItem |
| 5 | AuditItem | 32 | PhoneNumber | 108 | ProjectBudget |
| 6 | Authority | 33 | Photo | 109 | Budget |
| 7 | Category | 34 | PostalAddress | 110 | Board |
| 9 | Communication | 42 | Relationship | 111 | Queue |
| 10 | Permission | 44 | RelationshipEnd | 112 | QueueItem |
| 11 | User | 45 | RelationshipRole | 113 | Action |
| 12 | Email | 46 | RelationshipRolePair | 114 | Issue |
| 13 | AssetImpact | 51 | Skill | 115 | Decision |
| 14 | Comment | 52 | Subject | 116 | Dependency |
| 15 | EmailAddress | 57 | URLAddress | 117 | Risk |
| 16 | SecurityRole | 58 | Position | 118 | Deliverable |
| 17 | Favorite | 60 | Followup | 119 | Lesson |
| 18 | ServiceAddress | 100 | Project | 120 | Product |
| 19 | Industry | 101 | ProjectStatus | 121 | ProductLine |
| 22 | Interest | 102 | AssetRole | 122 | ProductState |
| 24 | KeyNote | 103 | Persona | 123 | ProductType |
| 25 | LifeEvent | 104 | Task | 124 | ProductVersion |
| 27 | AssetParentChild | 105 | Milestone | | |
| 28 | Organization | | | | |

**Inheritance:**
- `Subject` → `Person`, `Organization`
- `Address` → `PostalAddress`, `EmailAddress`, `PhoneNumber`, `ServiceAddress`, `URLAddress`
- `Item` → `Task`, `Action`, `Issue`, `Risk`, `Decision`, `Dependency`, `Deliverable`, `Lesson`

The RAID-style subtypes add no columns. They differ only by asset type, and an item's type can be changed in the UI (`saveitemtype.php`).

---

## 4. Data model (MySQL/MariaDB)

> **Important:** the `mysql/` folder is a raw MariaDB data directory. Its `hal/` database contains only `db.opt`, with **no table files**, so this snapshot holds **no application data**. The schema below is rebuilt from the `DESCRIBE` blocks and `DbColumn` definitions in every `*/db/*table.php`. We need a `mysqldump` of the real database before any data migration.

### 4.1 Security and framework (`common/security/db`, `common/db`)
- **asset**: asset_id PK, asset_type_id, created_by_subject_id, created_on_date, owner_subject_id, owner_assigned_on_date, modified_by_subject_id, modified_on_date, visibility
- **asset_type**: asset_type_id PK, asset_name
- **user**: user_id PK, user_name(32), language(2), password BLOB, recovery_question, recovery_answer BLOB, enabled, subject_id, role_id, password_last_changed
- **security_role**: role_id PK, organization_id, name, deprecated
- **permission**: permission_id PK, role_id, asset_type_id, create, read, update, delete (booleans)
- **audit**: audit_id PK, subject_id, asset_type_id, asset_id, activity (1 create, 2 read, 3 update, 4 delete), date_time, ip_address, data TEXT
- **photo**: photo_id PK, caption, mime_type, data BLOB, subject_id. Images are stored **in the DB**.

### 4.2 People and organizations (`db`, `address/db`, `relationship/db`)
- **person**: subject_id PK, first_name, last_name, nick_name, gender, nee (maiden name)
- **organization**: subject_id PK, name, top_level_department_id
- **department**: department_id, organization_id, name, short_name, number, manager_subject_id, deprecated, description
- **position** (work history): position_id, subject_id, title, department (text), location, start_date / finish_date (fuzzy, varchar 15), organization_id, authority_id, current, reports_to_subject_id, notes, position_order, exit_reason, employee_id
  - exit_reason: Quit, Laid off, Retired, Fired, Ended, Acquired, Internal move, Unknown
  - authority: Recommends, Approves, Evaluates, Influences, Buyer, Sponsor, Other
- **authority**: authority_id, description
- **skill**: skill_id, subject_id, name, proficiency, how_long, notes
- **interest**: interest_id, subject_id, level (−10 despises … +10 passionate), category1–4 (hierarchical **category** ids), notes
- **category**: category_id, parent_category_id, name, description. A tree used for interests and favorites (Music, Sports → Hockey → NHL, …).
- **favorite**: favorite_id, subject_id, category1–3, notes
- **keynote**: keynote_id, subject_id, text, valid_when (fuzzy), current. These are key notes about a person.
- **life_event**: event_id, type_id (birthday, graduation, new/lost/quit job, marriage, house, baby, divorce, retiring, illness, …), subject_id, state (in progress/complete), on_date (fuzzy), notes
- **followup**: followup_id, subject_id, action (phone, email, meeting, lunch, coffee, referral, send info, fill in profile, custom 1–10), followup_note, due_date, completed, completed_date, refer_subject_id
- **communication**: communication_id, sequence, address_id, text, on_date
- **comment**: comment_id, text, on_asset_id (on any asset)
- **starred_asset**: star_id, on_asset_id, subject_id, date_time (a per-user star on any asset)
- **industry**: industry_id, naics_code, sector_id, name, notes
- **asset_parent_child**: parent_child_id, parent_id, child_id (generic hierarchy)
- **asset_impact**: asset_impact_id, source_id, target_id, target_type_id, level_id, start_date, end_date, notes. This is a generic "X impacts Y at level L from date A to date B" link. HAL uses it for project → department and project/item → region or product line impact.
- **Addresses**: `subject_address` (subject_id ↔ address_id) and `address_qualifier` (address_id, type_id such as home or business), plus one table per kind:
  - `postal_address` (number, street, unit, city, state, postal_code(6), country_id)
  - `email_address` (account, domain_name)
  - `phone_number` (country_code, area_code, number, extension, device_type_id)
  - `service_address` (account, service_name, for IM and social networks)
  - `url_address` (url_type_id, url, title)
- **country**: country_id, country_code, country_name, notes
- **region**: region_id, country_id, qualifier_id, name, short_name, number, description, deprecated
- **Relationships**, modelled as two "ends" with roles:
  - **relationship_role**: id, name (Life partner, Mother, Father, Child, …), description, relationship_type
  - **relationship_role_pair**: source_role ↔ destination_role, with a qualifier. Mother ↔ Child is an example of the inverse-role lookup.
  - **relationship_end**: relationship_end_id, subject_id, relationship_role_id
  - **relationship**: relationship_id, from_relationship_end_id, to_relationship_end_id, strength (0/2/5/7/10), start_date / end_date / on_date (fuzzy), met_where (work, university, course, online, presentation, dinner, school), referred_by_subject_id, notes
  - `docs/HAL-relationships.txt` shows a worked example, and notes that some relationships exist in both directions.

### 4.3 Projects (HAL, `hal/db`)
- **project**: project_id PK, name(150, unique by rule), category (1–7: New Product Intro, New Tech Intro, Product/Tech Deployment, Network Maintenance, Internal Solution Dev, Internal App Maintenance, Process Improvement), description, type (Strategic, Growth, Maintenance), owner (text: e.g. "Network Services", "Product Development"), priority ("(1) High", "(2) Normal", "(3) Low"), complexity (Basic, Intermediate, Advanced), state, project_folder_url, customer_impact, organization_id, report_one … report_ten (booleans)
  - The report flags mark which departmental reports include the project: Engineering, Sales, Operations, Marketing, HR, Facilities, Executive.
- **project_status**: status_id, project_id, as_of_date, status_light (Green, Yellow, Red, On Hold), percent_complete, exec_status, notes, next_steps, doing and done (HTML snapshots of the Doing and Done items, taken at save time)
- **persona** (roster entry): persona_id, subject_id, on_asset_id (the project or product), on_asset_type_id, role_id → asset_role, primary_role, current_state, notes
- **asset_role** (project and product roles): role_id, organization_id, name, short_name, description, deprecated, asset_type_id (the asset type the role applies to: project or product)
- **milestone** (organization-level milestone definitions): milestone_id, organization_id, name, short_name, description, mandatory, multiple_allowed, order, deprecated, show_in_project_list
- **task** (a scheduled milestone instance on a project; extends item): task_id, milestone_id, start/end × planned/forecast/actual/first_planned, baselined
- **item** (work item and base for RAID): item_id, title(1–150), state (0 unknown, 1 not started, 7 doing, 11 done, 13 archived), percent_complete, blocked, assigned_to_subject_id, project_id, due_date_time, notes, priority (0 none, 2 low, 5 medium, 8 high, 10 urgent)
  - The model also has estimatedSize and sizeScale (t-shirt, story points, ideal hours, "Starbucks/Tim Hortons coffee", real hours, days or weeks; sizes 1/2/3/5/13/40/100). No column for these appears in `item`.
- **board**: board_id, name, project_id, archived, description
- **queue** (a board column): queue_id, board_id, name(≤40), place, wip_limit, item_state (the state an item takes on when it enters the queue), archived, definition_of_done
- **queue_item**: queue_item_id, queue_id, item_id, place, state_in_queue (doing, done or blocked)
- **dashboard_item** (pins an item or task to a project dashboard section): dashboard_item_id, item_asset_id, on_asset_id, order, section_id (1 Tasks, 2 Done, 3 Doing, 4 Not started, 5 Archived, 6 Budget)

### 4.4 Budgets
- **budget** (a budget in the financial system, e.g. Oracle Financials): budget_id, financial_project_id (unique), financial_project_name, financial_budget_id, notes. The model also has `shared`.
- **project_budget** (many-to-many link between project and budget): project_budget_id, project_id, budget_id, notes
- **budget_history** (imported snapshots): budget_history_id, financial_project_id, import_id, as_of_date_time, plus CAPEX and OPEX × (total, previous fiscal, current fiscal, future fiscal) × (budget, spent, committed, remaining)
- `docs/Budgets.docx` documents these classes and has a class diagram.

### 4.5 Product catalogue
- **product_line**: id, organization_id, name, description, deprecated
- **product_type**: type_id, type_name, organization_id, deprecated
- **product_state**: state_id, state_name, description, organization_id, deprecated
- **product**: product_id, organization_id, name, product_line_id, state_id, type_id, product_url, description, deprecated. The model also has a group: Commercial or Residential.
- **product_version**: id, name, number, product_id, state_id, folder_url, description, deprecated
- Products can have rosters (Persona with on_asset_type = Product).

---

## 5. Features and screens

The navigation bar is `ui/navbar.php`. The UI is Bootstrap 3 tabs and menus plus jQuery UI modal dialogs, with inline click-to-edit fields (jEditable). Most saves are AJAX calls to `save*.php` endpoints that return JSON.

### 5.1 HAL (project management)
| Screen | File | What it does |
|---|---|---|
| **Projects list** | `hal/ui/projects.php` | Portfolio grid. It filters by state, report or department flag and category. Columns: name, PM, exec sponsor, team, state, key milestones (milestones with `show_in_project_list`), latest exec status and light, status notes, Doing/Done, CAPEX budget and remaining. It can **export** to CSV or Google Sheet. |
| **Project page** | `hal/ui/project.php` + `tabs.php` | Tabs, each gated by permissions: **Dash**, **Milestones**, **Board**, **Budget** (only when budgets are linked), **Roster**, **Impacts**, **Status**, **Settings** (admin or primary PM only). |
| Dashboard tab | `dashboard.php`, `dashboarditemshtml.php` | Shows description, customer impact, PM, exec sponsor, folder URL and state. A state change asks for confirmation and must follow the project state machine. Also shows pinned tasks with planned/forecast/actual dates, pinned items by state, and a CAPEX budget summary for the current fiscal year. Pinned items can be reordered (`savedashboardorder.php`). |
| Milestones tab | `tasks.php`, `taskdialog.php` | Lists tasks with milestone, title, owner, start/end, notes and baseline. There is an option to pin a task to the dashboard. |
| Board tab | `board.php` (+ `board.js`, XSL) | **Kanban**: queues as columns, item cards with type icon, priority, blocked flag, assignee and stars. Supports drag-and-drop (`saveplaces.php`), inline edits, comments, clone item, change type (item/action/risk/issue/decision/dependency/deliverable/lesson), "pull to" another queue, and filters (search, assignee, updated today/last hour/3 days/7 days, starred). **Archive done** moves all Done items to the Archived queue and un-pins them. **Load archive** shows archived items. It can export cards. |
| Queues admin | `queues.php` | Defines the board's columns: name, order, WIP limit, mapped item state, definition of done, default assignee and archived flag. Changing a queue's state cascades that state to all of its items. |
| Roster tab | `roster.php` | Add a person (from the people directory) with a role, state and notes. Show or hide alumni. **Clone the roster** to another project, skipping duplicates; clones are non-primary and Active. Export to CSV or Google Sheet (`rosterexport*.php`). |
| Impacts tab | `projectimpact.php`, `projectimpactsummary.php`, `projectdepartmentimpactdialog.php` | Department and product-line impact, each with a level and date range. The start date must be the first of a month, the end date the last of a month, and the end must come after the start. A summary view rolls these up. |
| Status tab | `projectstatuses.php`, `projectstatusdialog.php` | History of status reports: date, light, % complete, exec status, notes, next steps. Each save snapshots the current Doing and Done items as HTML. **Export exec status** writes to the Google Sheet "HAL LOVES Master Project Log", with per-category tab, header row and column mapping. |
| Budget tab | `budget.php`, `budgets.php` | The linked financial budgets and their imported history. |
| Settings tab | `projectsettings.php` | Name, category, type, priority, complexity, folder URL, visibility, report flags, primary PM and board name. |
| Item detail | `hal/ui/item.php` | Full item view and edit, with comments and region impacts. |
| Admin: Milestones | `milestones.php` | Organization milestone catalogue: mandatory, multiple allowed, order, show in list, deprecated. |
| Admin: Project roles | `roles.php` | Asset roles for projects and products. |
| Admin: Users | `users.php`, `userdialog.php` | User name, person, security role, language, enabled, password. |
| Admin: Products | `products.php`, `productlines.php`, `producttypes.php`, `productstates.php`, `productversions.php` | Product catalogue CRUD. |
| Imports | `oracleimport.php` | Imports a tab-separated Oracle Financials export from `data/` into `budget_history`. The header row maps the fields. It runs from the CLI or the web. |

### 5.2 People and relationship manager
| Screen | File | What it does |
|---|---|---|
| Home / search | `ui/default.php`, `showpeople.php`, `showpeopletext.php`, `advancedsearch.php` | Searches people by name, organization, position (title, department, location, authority, current, exit reason), skills, interests (category levels), life events, keynotes, city/state/country, region and relationship strength. Offers A–Z paging, limits and ordering, display modes (cards, table, text), highlighting and a **photo directory**. |
| View person | `viewperson.php`, `viewpersontext.php`, `personcard.php` | Profile: photo, contact addresses, positions (work history), relationships, skills, interests, life events, keynotes, follow-ups, favorites, the projects the person is on (master org), comments and stars. |
| Edit person | `editperson.php`, `saveperson.php` | A large form that edits all of the above. Includes **fuzzy date** inputs (year/month/day/season are each optional). |
| Relationships | `relationships.php`, `relationshipdialog.php` | Create typed relationships with inverse roles, strength, where and when they met, and who referred them. |
| Positions | `positiondialog.php`, `positionspanel.php` | Work history with reorder (`savepositionorder.php`), reports-to and exit reason. |
| Follow-ups | `followupdialog.php`, `followupspanel.php`, `mfollowups.php` | A to-do list about people with due dates, completion and referrals. |
| Organizations | `organizations.php`, `companiessearch.php` | Organization list and search. |
| Admin | `admin/departments.php`, `regions.php`, `permissions.php` | Department tree (with manager), regions per country, and the role × asset-type permission matrix. |
| Mobile | `mpeople.php`, `mshowpeople.php`, `meditfollowup.php`, `mfollowups.php` | Simplified mobile views. |
| vCard | `address/vcard.php`, `vcardimport.php` | Import and export people as vCard (Outlook and Samsung samples are in tests). |
| Export | `personexport.php` | Exports people. |
| LinkedIn sync | `linkedin/syncedin.php` | Matches LinkedIn positions JSON against existing work history and normalizes organization names (strips "Inc." and similar). Uses the old LinkedIn v1 API, which is dead. |

---

## 6. Business rules (in code)

1. **Project state machine** (`Project::$ProjectStates`). A row is the current state and a column is the allowed next state.

   | from \ to | Not Started | In Progress | On Hold | Completed | Cancelled |
   |---|---|---|---|---|---|
   | Not Started | ✓ | ✓ | ✓ | ✗ | ✓ |
   | In Progress | ✓ | ✓ | ✓ | ✓ | ✓ |
   | On Hold | ✓ | ✓ | ✓ | ✓ | ✓ |
   | Completed | ✗ | ✓ | ✗ | ✓ | ✗ |
   | Cancelled | ✗ | ✓ | ✗ | ✓ | ✗ |

2. A project needs a name, and the name must be unique.
3. **Tasks and milestones**:
   - Percent complete must be between 0 and 100.
   - If a milestone has `multiple_allowed = 0`, only one task per project may use it (`allowedmilestones.php` hides used single-use milestones).
   - Tasks for *mandatory* ("key") milestones cannot be deleted.
   - On the first baseline, the planned dates are copied to `*_first_planned`, which preserves the original commitment for slip tracking.
4. **Items**:
   - Title is 1–150 characters.
   - Moving an item into a queue sets the item state to the queue's `item_state`.
   - A move between queues is audited. A reorder within a queue is not.
   - Archiving moves every Done item to the first Archived queue, sets state Archived, removes it from dashboards and renumbers places.
5. **Project status**:
   - Requires a project, a date, an exec status, a valid light and a valid %.
   - Doing and Done are snapshotted as HTML when the status is saved.
6. **Roster clone**: skips people already on the target roster, sets primary = false and state = Active, and copies notes.
7. **Impacts**: dates are whole months (1st through last day), and the end must come after the start.
8. **Asset roles** need a name, an organization and a type, and cannot be deleted while in use.
9. **Products** need a name, organization, type, state and product line. **Product versions** need an organization, product, name and state.
10. **Milestone** short names are 1–20 characters and names are 1–255 characters. Both must be unique per organization, and an order is required.
11. Many lists hide records flagged `deprecated` instead of deleting them.
12. **Size scale mapping** (from settings): SIZE_1 is 3 hours, SIZE_2 is 6 hours, and so on (Fibonacci-like), used for reporting.

---

## 7. Integrations

| Integration | Where | Notes |
|---|---|---|
| Google Drive / Sheets (OAuth2) | `common/google/bgoogle.php`, `googlesheetimport.php`, `hal/exportexecstatus.php`, `hal/rosterexport_usinggooglesheetapi.php` | Uses Drive scope. Status and roster exports go to Sheets. The OAuth client secret JSON lives in the source root, and the redirect URI is hard-coded to the production host. Also uses the deprecated `asimlqt/php-google-spreadsheet-client` (GData feeds, which no longer work). |
| Oracle Financials | `hal/oracleimport.php` | TSV file import into `budget_history`. |
| LinkedIn | `linkedin/*` | v1 API. Dead. |
| Email | `common/email.php` | PHP `mail()`. `SEND_EMAIL = FALSE` by default. "Email" links open a web-mail compose URL (Fastmail by default, or Gmail, Live or Yahoo). |
| MongoDB (experiments) | `common/db/mongo.php`, `hal/bongo.php`, `common/google/iotmapimport.php`, `hal/organization_export.json` | These are **prototypes only**, not used by HAL. `mongo.php` inserts sample users. `bongo.php` reads an `iotmap.organizations` collection and writes prose about companies. `organization_export.json` (~0.9 MB) is a mongoexport of IoT-map organizations (name, url, social networks, location, products, history). They belong to a separate "IoT map" project. |
| Redis | `common/redis/test.php` | Test only. |
| Docker | `docs/README`, `docs/docker.txt` | `docker-compose up` with a `haldb` MariaDB container. No compose file was uploaded. |

`docs/*.txt` (angular, express, laravel, mean, mongo, vuejs, ruby, redis, git, docker) are personal learning notes about candidate stacks, not specs.

---

## 8. Configuration

- `common/db/dbcredentials.php` holds the DB name, host, user and password as PHP constants. It is checked in. _Values intentionally omitted here._ A template exists. (The README path `utils/` is out of date. The live file is `common/db/`, and there is a stray copy in the people module's `utils/dbcredentials.php`.)
- `customsettings.php` (plus two per-organization variants) is per-deployment config as PHP constants and globals:
  - master organization id and default country
  - hard-coded role ids, password life and regex
  - web-mail URL
  - project categories, report names and flags
  - Google Sheet name and tab mapping for status export
  - follow-up action list
  - size scales
- The Google OAuth client secret JSON is in the source root, and `hal/token.json` holds a stored OAuth token. **Both are credentials and must be rotated and kept out of the repo.**
- Trace and debug: `traceOn()` writes to the screen or to `/var/www/<file>`.
- Front-end libraries: jQuery 2.2.4, jQuery UI 1.8–1.11, Bootstrap 3.3.6, bootstrap-datepicker 1.6.1, jEditable 1.7.1, js.cookie. Loaded from CDNs and the `js/` and `css/` folders. `css/blog/` is a stray WordPress install and is unrelated.
- Composer `vendor/` is not included. The code needs `mongodb/mongodb`, `google/apiclient`, `asimlqt/php-google-spreadsheet-client` and a markdown library.

---

## 9. Tech debt and security issues

**Security (must fix, not port):**
1. **SQL injection.** SQL is built by string concatenation everywhere. Values are only `addslashes()`-escaped for VARCHAR/TEXT, filter values (`getAndLike`, `FILTER_IN`) are inserted raw, and ids are often quoted, not bound.
2. **Weak password hashing.** `crypt()` salted with the user name. Recovery answers are stored reversibly or in weak form.
3. **HTTP Basic Auth** with no logout, no MFA and no rate limiting. Security depends entirely on TLS.
4. **XSS risk.** Output is hand-built HTML through `echo`, with little encoding. Status "doing/done" is stored as HTML and re-rendered.
5. **No CSRF protection** on any of the ~45 `save*.php` / `delete*.php` endpoints, which accept GET or POST equally.
6. **Secrets in the source tree**: DB credentials, Google client secret and an OAuth token. Personal emails appear in `common/db/mongo.php` test data.
7. Read authorization is enforced per type and project. Visibility `PRIVATE`/`ORGANIZATION` is only partly enforced (`Asset::isAllowed`).

**Technical debt:**
- The id comes from `INSERT` into `asset` plus `mysqli_insert_id`, with no transaction (the code says "OMG!"). A failed child insert deletes the asset by hand.
- Globals everywhere (`$User`, `$Authorizer`, `$strings`, settings arrays). Role, organization and country ids are hard-coded as magic numbers.
- Asset type id numbers and string ids are shared across PHP and JS.
- Dates: fuzzy dates are stored as `varchar(15)` ("YYYY-MM-DD-SS"), and some rows contain `0000-00-00`.
- Schema oddities:
  - `project.state`, `priority` and `complexity` are free strings with labels baked in ("(1) High").
  - There are ten numbered `report_*` boolean columns.
  - `wip_limit` is `tinyint(1)`.
  - `postal_code` is varchar(6), which is Canada-only.
  - `interest` and `favorite` have category1–4 columns instead of a path.
  - `item` has no estimated-size column, though the model has one.
  - `budget.shared` exists in the model but not in the table.
- An N+1 query pattern (each asset load runs an extra 3-way person join), and timing hacks carry "@todo 400ms" comments.
- Photos are stored as BLOBs in MySQL.
- The PHP tests are print-only pages (e.g. a table test echoes its CREATE SQL), with no assertions.
- Dead code: LinkedIn v1, the GData spreadsheet client, the WordPress blog, `mtest*.php` and `personacollectionclone.php`.

---

## 10. Migration notes (TypeScript + MongoDB Atlas + Render)

**Suggested stack.** One TypeScript monorepo deployed to Render as a web service:
- Next.js (React) or Express plus a React SPA
- Zod schemas shared between client and server
- The official `mongodb` driver or Mongoose
- Auth.js or Lucia with Argon2/bcrypt, plus Google sign-in (this replaces the custom OAuth)
- Render cron jobs for imports and exports
- Atlas for data, and S3/R2 or Atlas GridFS for photos and files

**Proposed collections** (embed what is always read together, reference what is shared):

| Collection | Contents | Replaces |
|---|---|---|
| `people` | name, gender, nee, photoRef, `addresses[]` (typed: postal, email, phone, service, url, with qualifier), `positions[]`, `skills[]`, `interests[]` (category path + level), `favorites[]`, `lifeEvents[]`, `keynotes[]`. Fuzzy dates become `{year?, month?, day?, season?}`. | person, subject, subject_address, the address tables, position, skill, interest, favorite, life_event, keynote |
| `organizations` | name, departments tree (embedded, with managerId), industry, addresses | organization, department |
| `relationships` | `{ from: {personId, role}, to: {personId, role}, strength, met: {where, how, on}, referredBy, start, end, notes }`. One document per edge. A `relationshipRoles` lookup holds inverse pairs. | relationship_end, relationship, relationship_role(_pair) |
| `followups` | personId, action, note, due, completedAt, referTo, ownerId | followup |
| `users` | email/username, passwordHash, role, language, enabled, personId, authProviders | user |
| `roles` / `permissions` | permission matrix as `{role, resource, actions[]}` | security_role, permission |
| `projects` | core fields as enums, `reports[]`, `folderUrl`, `visibility`, embedded `roster[]` (personId, roleId, primary, state, notes), embedded `statusHistory[]` (or its own collection if large), `budgetIds[]`, `impacts[]` | project, persona (for projects), project_status, project_budget, asset_impact |
| `milestones` | org catalogue | milestone |
| `tasks` | projectId, milestoneId, assignee, `dates: {planned, forecast, actual, firstPlanned}`, baselined, pinned | task |
| `items` | projectId, `kind` (item, action, issue, risk, decision, dependency, deliverable, lesson), title, state, priority, blocked, assignee, due, percent, notes, `estimate {size, scale}`, `comments[]`, `impacts[]`, `stars[]`, `board: {boardId, queueId, place, stateInQueue}`, `pinned: {section, order}` | item, the RAID subtypes, queue_item, dashboard_item, comment, starred_asset |
| `boards` | projectId, name, archived, embedded `queues[]` (name, place, wipLimit, itemState, definitionOfDone, archived, defaultAssignee) | board, queue |
| `budgets` | financialProjectId, name, financialBudgetId, shared, notes | budget |
| `budgetHistory` | time-series collection keyed by financialProjectId and asOf | budget_history |
| `products` | line, type, state, url, embedded `versions[]`, roster | product, product_version (and its personas) |
| `productLines`, `productTypes`, `productStates`, `assetRoles`, `regions`, `countries`, `categories` | lookups | the corresponding tables |
| `auditLog` | append-only: actorId, entityType, entityId, action, at, ip, diff | audit |

**Key decisions and work items:**
1. **Drop the `asset` supertype.** Put `createdBy/At`, `updatedBy/At`, `ownerId` and `visibility` on every document through a shared base schema. Keep a `legacyId` field on each document (the old asset_id) so the old references to "any asset" (comments, stars, impacts, audit) can be remapped.
2. **Get a real data dump first.** The uploaded MariaDB folder has no HAL tables. Ask for `mysqldump hal` from the live server (or the docker volume). Then write an idempotent ETL script (TypeScript) that turns MySQL rows into Mongo documents, with a validation report.
3. **Replace the magic-number configuration** (role ids, master org, categories, report names, Google Sheet mapping) with an `settings` collection or environment variables. Make organization-scoped config multi-tenant-ready, since three customsettings variants exist.
4. Rebuild authorization as one policy module (role permission + project roster + primary PM + creator + visibility), with unit tests that cover the rules in §2.3.
5. Store status "doing/done" snapshots as **structured item references or copies, not HTML**.
6. Replace Basic Auth with session or JWT auth, Argon2 hashes, and a password reset email. Old crypt hashes can't be converted, so force a reset on first login (or verify with crypt once and then rehash).
7. Move photos out of BLOBs into object storage.
8. Port exports (CSV, Google Sheets via the Sheets v4 API, vCard) and the Oracle TSV import as background jobs.
9. Drop the LinkedIn v1 sync, the WordPress blog and the GData client. Keep the IoT-map Mongo experiments separate.
10. Make the i18n string tables (~200 KB of EN/FR strings keyed by numeric constants) into JSON message catalogues with named keys.
11. Suggested baby-step order:
    1. auth and users
    2. people and organizations (read-only)
    3. projects list and dashboard
    4. roster
    5. board and items
    6. milestones and tasks
    7. status reports
    8. budgets and imports
    9. impacts and products
    10. People extras (relationships, follow-ups, interests)
    11. exports
