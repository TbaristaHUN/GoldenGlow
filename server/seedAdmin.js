const bcrypt = require('bcrypt');
const pool = require('./config/db');
require('dotenv').config();

async function createInitialAdmin() {
    const email = 'admin@goldenglow.hu';
    const plainPassword = 'GoldenGlow2027!';

    try {
        const saltRounds = 10;
        const passwordHash = await bcrypt.hash(plainPassword, saltRounds);

        const userRes = await pool.query(
            `INSERT INTO users (email, password_hash, role) 
             VALUES ($1, $2, 'admin') 
             ON CONFLICT (email) DO NOTHING 
             RETURNING id`,
            [email, passwordHash]
        );

        if (userRes.rows.length > 0) {
            const userId = userRes.rows[0].id;
            await pool.query('UPDATE specialists SET user_id = $1 WHERE id = 1', [userId]);
            console.log(`Sikeresen létrehozva! Email: ${email} | Jelszó: ${plainPassword}`);
        } else {
            console.log('Ez az admin fiók már létezik az adatbázisban.');
        }
    } catch (err) {
        console.error('Hiba:', err);
    } finally {
        pool.end();
    }
}

createInitialAdmin();