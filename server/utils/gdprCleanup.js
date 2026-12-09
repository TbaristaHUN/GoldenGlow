const pool = require('../config/db');

async function runGdprCleanup() {
    try {
        const bookingsRes = await pool.query(`
            UPDATE bookings
            SET customer_name = 'Anonimizált vendég (GDPR)',
                customer_phone = '',
                customer_email = '',
                notes = ''
            WHERE end_time < NOW() - INTERVAL '30 days'
              AND customer_name != 'Anonimizált vendég (GDPR)'
        `);

        // 2. Régi, lejárt munkanapok törlése (30 nap után)
        const shiftsRes = await pool.query(`
            DELETE FROM specialist_shifts
            WHERE work_date < CURRENT_DATE - INTERVAL '30 days'
        `);

        if (bookingsRes.rowCount > 0 || shiftsRes.rowCount > 0) {
            console.log(`GDPR tisztítás lefutott: ${bookingsRes.rowCount} régi foglalás anonimizálva, ${shiftsRes.rowCount} régi munkanap törölve.`);
        }
    } catch (err) {
        console.error('GDPR automatikus tisztítási hiba:', err);
    }
}

function startGdprScheduler() {

    runGdprCleanup();
    const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
    setInterval(runGdprCleanup, TWENTY_FOUR_HOURS);
}

module.exports = { startGdprScheduler };