# Golden Glow – Ahol a szépség és a feltöltődés kéz a kézben jár

A debreceni **Golden Glow Hair & Beauty** szépségszalon reszponzív weboldala és online időpontfoglaló rendszere.

A látogatók megismerhetik a szalon szakembereit, áttekinthetik a szolgáltatásokat és az árlistákat, megtalálhatják a szalon elérhetőségeit, valamint közvetlenül online is foglalhatnak vagy lemondhatnak időpontot.

## Főbb funkciók

- **Bemutatkozó oldalak és árlisták:** fodrászati, kozmetikai és körmös szolgáltatások, szakemberek bemutatása és elérhetőségek
- **Online időpontfoglalás (`foglalas.html`):** szakember-, szolgáltatás- és dátumválasztás, valós idejű szabad idősávok, múltbeli időpontok tiltása, visszatérő vendég adatok megjegyzése (`localStorage`) és Google Naptár mentés
- **Ütközésvédett foglalásmentés:** tranzakció-alapú (`BEGIN` / `COMMIT` / `ROLLBACK`) adatbázis-kezelés a párhuzamos foglalások kizárására
- **Automatikus e-mail értesítők (Resend API):** HTML visszaigazoló levél a vendégnek (Google Naptár gombbal és egyedi lemondó linkkel), valamint értesítő a szakembernek
- **Vendég általi időpontlemondás (`lemondas.html`):** biztonságos, egyszer használatos token alapú lemondási felület
- **Admin és szakember kezelőfelület:** bejelentkezés, műszakok (`specialist_shifts`) megnyitása/törlése és beérkezett foglalások kezelése
- **Reszponzív megjelenés:** mobilon és asztali böngészőben is kényelmesen használható elrendezés

## Technológiák

### Frontend
- **HTML5 & CSS3:** szemantikus felépítés és egységes arculat (`shared.css`)
- **Flexbox, CSS Grid és médialekérdezések:** reszponzív elrendezés
- **Google Fonts (`Cinzel` & `Fira Sans`):** tipográfia
- **Vanilla JavaScript (`fetch` API):** aszinkron kommunikáció a backenddel és kliensoldali állapotkezelés

### Backend & Infrastruktúra
- **Node.js & Express:** REST API végpontok a foglalásokhoz, műszakokhoz és hitelesítéshez
- **PostgreSQL (Neon):** relációs adatbázis a szakemberek, szolgáltatások, műszakok és foglalások tárolásához
- **Resend API:** HTTPS-alapú tranzakciós e-mail küldés (visszaigazolások és lemondási értesítők)
- **Render:** backend hosztolás és automatikus deploy GitHubról

## Oldalak és fájlok

| Fájl vagy mappa | Tartalom |
| :--- | :--- |
| `index.html` | Főoldal |
| `szolgaltatasok.html` | A szolgáltatások áttekintése |
| `arlista-fodrasz.html` | Fodrászati árlista |
| `arlista-kozmetika.html` | Kozmetikai és körmös árlisták |
| `rolunk.html` | A szalon szakembereinek bemutatása |
| `kapcsolat.html` | A szalon elérhetőségei |
| `foglalas.html` | Online időpontfoglaló felület |
| `lemondas.html` | Időpont lemondása e-mailben kapott tokennel |
| `adatkezeles.html` | Adatkezelési tájékoztató |
| `shared.css` | Az oldalak közös stílusai |
| `Photos/` | Fotók és ikonok |
| `server/` | Node.js / Express backend, útvonalak (`routes/bookings.js`) és e-mail küldő modul (`utils/mailer.js`) |

## Helyi futtatás és környezeti változók

A statikus frontend oldalak közvetlenül megnyithatók böngészőben vagy helyi fejlesztői szerverrel (pl. VS Code Live Server). A teljes foglalási és e-mail küldési funkciókhoz a backend szerver futtatása szükséges az alábbi környezeti változókkal:

- `DATABASE_URL` – Neon PostgreSQL kapcsolati karakterlánc
- `JWT_SECRET` – titkos kulcs az admin/szakember hitelesítéshez
- `RESEND_API_KEY` – Resend API kulcs az e-mail értesítőkhöz
- `RESEND_FROM` – hitelesített feladó e-mail cím (pl. `Golden Glow Szalon <foglalas@goldenglow.hu>`)
- `FRONTEND_URL` – a frontend alapértelmezett URL-je a lemondó linkekhez
- `STAFF_NOTIFY_EMAIL` – központi értesítési e-mail cím a szalon foglalásaihoz

<img width="1920" height="1243" alt="Screenshot 2026-11-05 at 15 14 04" src="https://github.com/user-attachments/assets/bb39652e-b9e7-41e8-92a4-57a71175c8c9" />
<img width="1920" height="1243" alt="Screenshot 2026-11-05 at 15 13 56" src="https://github.com/user-attachments/assets/1176995c-4fa7-4f4a-8071-f7fc4e117d7e" />

