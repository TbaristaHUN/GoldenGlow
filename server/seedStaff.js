require('dotenv').config();
const bcrypt = require('bcrypt');
const { Pool } = require('pg');

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

const staffMembers = [
    // Anna – üzletvezető (főadmin)
    { label: 'Anna (Üzletvezető)', email: 'bazso.anna99@gmail.com', role: 'admin', specialistName: null },

    // Szakemberek (staff jogosultság – csak a saját naptárukat látják és nyitják)
    { label: 'Dankai Enikő', email: 'eniko@goldenglow.hu', role: 'staff', specialistName: 'Dankai Enikő' },
    { label: 'Kovács Evelin', email: 'evelin@goldenglow.hu', role: 'staff', specialistName: 'Kovács Evelin' },
    { label: 'Kis Rita', email: 'rita@goldenglow.hu', role: 'staff', specialistName: 'Kis Rita' },
    { label: 'Szilágyi Olívia', email: 'olivia@goldenglow.hu', role: 'staff', specialistName: 'Szilágyi Olívia' }
];

async function seedStaff() {
    const tempPassword = 'GoldenGlow2027!';
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(tempPassword, salt);

    try {
        for (const member of staffMembers) {
            let specialistId = null;

            if (member.specialistName) {
                const specRes = await pool.query(
                    'SELECT id FROM specialists WHERE name ILIKE $1 LIMIT 1',
                    [`%${member.specialistName}%`]
                );
                if (specRes.rows.length > 0) {
                    specialistId = specRes.rows[0].id;
                } else {
                    console.warn(`Figyelem: Nem található szakember ilyen névvel: ${member.specialistName}`);
                }
            }

            await pool.query(
                `INSERT INTO users (email, password_hash, role, specialist_id)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (email) DO UPDATE
                 SET role = EXCLUDED.role, specialist_id = EXCLUDED.specialist_id`,
                [member.email, passwordHash, member.role, specialistId]
            );

            console.log(`Kész: ${member.label} (${member.email}) -> ${member.role}`);
        }

        console.log(`\nMinden fiók létrehozva! Ideiglenes jelszó mindenkinek: ${tempPassword}`);
    } catch (err) {
        console.error('Hiba a dolgozók létrehozásakor:', err);
    } finally {
        await pool.end();
    }
}

seedStaff();