const { startGdprScheduler } = require('./utils/gdprCleanup');
const express = require('express');
const cors = require('cors');
require('dotenv').config();
const pool = require('./config/db');
const authRoutes = require('./routes/auth');
const bookingRoutes = require('./routes/bookings');
const reviewsRouter = require('./routes/reviews');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Útvonalak
app.use('/api/auth', authRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/reviews', reviewsRouter);

app.get('/api/health', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM specialists');
        res.json({
            status: 'OK',
            message: 'Golden Glow API és adatbázis működik!',
            specialists: result.rows
        });
    } catch (err) {
        console.error('Adatbázis hiba:', err);
        res.status(500).json({ status: 'ERROR', message: 'Nem sikerült csatlakozni az adatbázishoz.' });
    }
});

app.listen(PORT, () => {
    console.log(`Szerver fut a http://localhost:${PORT} címen`);
    startGdprScheduler();
});