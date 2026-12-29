function normalizeBaseUrl(rawUrl) {
    const trimmed = (rawUrl || 'https://goldenglow.jtibor9206.workers.dev').trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
}

const FRONTEND_BASE_URL = normalizeBaseUrl(process.env.FRONTEND_URL);
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_ADDRESS = process.env.RESEND_FROM || 'Golden Glow Szalon <onboarding@resend.dev>';

function buildGoogleCalendarUrl(title, startIso, endIso, details) {
    const formatCalDate = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const dates = `${formatCalDate(startIso)}/${formatCalDate(endIso)}`;
    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: title,
        dates: dates,
        details: details,
        location: 'Golden Glow Hair & Beauty'
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function formatBudapestDate(isoString) {
    return new Date(isoString).toLocaleString('hu-HU', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Budapest'
    });
}

function getStaffTargetEmail(specialistEmail) {
    if (specialistEmail && !specialistEmail.endsWith('@goldenglow.hu')) {
        return specialistEmail;
    }
    return process.env.STAFF_NOTIFY_EMAIL || process.env.EMAIL_USER || null;
}

async function sendViaResend({ to, subject, html }) {
    if (!RESEND_API_KEY) {
        console.log('E-mail küldés kihagyva: hiányzik a RESEND_API_KEY környezeti változó!');
        return;
    }
    if (!to) return;

    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${RESEND_API_KEY}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            from: FROM_ADDRESS,
            to: Array.isArray(to) ? to : [to],
            subject,
            html
        })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(`Resend API hiba (${res.status}): ${JSON.stringify(data)}`);
    }
    console.log('E-mail sikeresen elküldve (Resend ID):', data.id);
}

async function sendBookingEmails({ customerName, customerEmail, customerPhone, specialistName, specialistEmail, serviceName, startTime, endTime, notes, cancelToken }) {
    const formattedDate = formatBudapestDate(startTime);
    const calendarUrl = endTime
        ? buildGoogleCalendarUrl(`Golden Glow – ${serviceName}`, startTime, endTime, `Szakember: ${specialistName}`)
        : null;
    const cancelUrl = cancelToken
        ? `${FRONTEND_BASE_URL}/lemondas.html?token=${encodeURIComponent(cancelToken)}`
        : null;

    if (customerEmail) {
        try {
            await sendViaResend({
                to: customerEmail,
                subject: `Időpont visszaigazolás – Golden Glow (${formattedDate})`,
                html: `
                    <div style="font-family: Arial, sans-serif; max-width: 550px; margin: auto; border: 1px solid #d4af37; border-radius: 10px; padding: 24px; background: #181818; color: #f5f5f5;">
                        <h2 style="color: #d4af37; text-align: center; letter-spacing: 1px;">GOLDEN GLOW</h2>
                        <p>Kedves <strong>${customerName}</strong>!</p>
                        <p>Köszönjük foglalásodat! Az alábbi időpontot rögzítettük rendszerünkben:</p>
                        <div style="background: #252525; padding: 16px; border-radius: 8px; border-left: 4px solid #d4af37; margin: 16px 0;">
                            <p style="margin: 6px 0;"><strong>Szakember:</strong> ${specialistName}</p>
                            <p style="margin: 6px 0;"><strong>Szolgáltatás:</strong> ${serviceName}</p>
                            <p style="margin: 6px 0;"><strong>Időpont:</strong> ${formattedDate}</p>
                        </div>
                        ${calendarUrl ? `
                        <div style="text-align: center; margin: 20px 0;">
                            <a href="${calendarUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 12px 20px; background: #d4af37; color: #121212; text-decoration: none; font-weight: bold; border-radius: 6px;">+ Mentés Google Naptárba</a>
                        </div>` : ''}
                        ${cancelUrl ? `
                        <div style="text-align: center; margin: 18px 0;">
                            <a href="${cancelUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 10px 16px; background: #252525; color: #ff6b6b; border: 1px solid #e74c3c; text-decoration: none; border-radius: 6px; font-weight: bold;">Időpont lemondása</a>
                        </div>
                        <p style="font-size: 0.78rem; color: #999999; text-align: center; word-break: break-all;">
                            Ha a gomb nem működik, másold be ezt a linket a böngészőbe:<br>
                            <a href="${cancelUrl}" target="_blank" rel="noopener noreferrer" style="color: #d4af37;">${cancelUrl}</a>
                        </p>` : ''}
                        <p style="font-size: 0.9rem; color: #bbbbbb;">Amennyiben módosítani vagy lemondani szeretnéd az időpontot, kérjük, jelezd telefonon legalább 24 órával korábban.</p>
                        <p style="margin-top: 20px; color: #d4af37;">Szeretettel várunk!<br><strong>Golden Glow csapata</strong></p>
                    </div>
                `
            });
        } catch (err) {
            console.error('Vendég visszaigazoló e-mail hiba:', err);
        }
    }

    const targetStaffEmail = getStaffTargetEmail(specialistEmail);
    if (targetStaffEmail) {
        try {
            await sendViaResend({
                to: targetStaffEmail,
                subject: `Új foglalás (${specialistName}): ${customerName} – ${formattedDate}`,
                html: `
                    <div style="font-family: Arial, sans-serif; max-width: 550px; padding: 20px; border: 1px solid #ddd; border-radius: 8px;">
                        <h3 style="color: #b8962e;">Új online foglalás – Golden Glow</h3>
                        <p><strong>Szakember:</strong> ${specialistName}</p>
                        <p><strong>Vendég neve:</strong> ${customerName}</p>
                        <p><strong>Telefonszám:</strong> ${customerPhone}</p>
                        <p><strong>E-mail cím:</strong> ${customerEmail || 'Nem adott meg'}</p>
                        <p><strong>Szolgáltatás:</strong> ${serviceName}</p>
                        <p><strong>Időpont:</strong> ${formattedDate}</p>
                        <p><strong>Megjegyzés:</strong> ${notes || '-'}</p>
                    </div>
                `
            });
        } catch (err) {
            console.error('Szakember értesítő e-mail hiba:', err);
        }
    }
}

async function sendCancellationEmail({ customerName, customerEmail, specialistName, specialistEmail, serviceName, startTime }) {
    const formattedDate = formatBudapestDate(startTime);

    if (customerEmail) {
        try {
            await sendViaResend({
                to: customerEmail,
                subject: `Időpont törlése – Golden Glow (${formattedDate})`,
                html: `
                    <div style="font-family: Arial, sans-serif; max-width: 550px; margin: auto; border: 1px solid #444; border-radius: 10px; padding: 24px; background: #181818; color: #f5f5f5;">
                        <h2 style="color: #d4af37; text-align: center;">GOLDEN GLOW</h2>
                        <p>Kedves <strong>${customerName}</strong>!</p>
                        <p>Tájékoztatunk, hogy az alábbi időpontod törlésre került rendszerünkben:</p>
                        <div style="background: #252525; padding: 14px; border-radius: 8px; border-left: 4px solid #e74c3c; margin: 16px 0;">
                            <p style="margin: 5px 0;"><strong>Szakember:</strong> ${specialistName}</p>
                            <p style="margin: 5px 0;"><strong>Szolgáltatás:</strong> ${serviceName || 'Kezelés'}</p>
                            <p style="margin: 5px 0;"><strong>Eredeti időpont:</strong> ${formattedDate}</p>
                        </div>
                        <p style="font-size: 0.9rem; color: #bbbbbb;">Ha új időpontot szeretnél foglalni, weboldalunkon bármikor megteheted.</p>
                        <p style="margin-top: 20px; color: #d4af37;">Üdvözlettel,<br><strong>Golden Glow csapata</strong></p>
                    </div>
                `
            });
        } catch (err) {
            console.error('Vendég lemondó e-mail hiba:', err);
        }
    }

    const targetStaffEmail = getStaffTargetEmail(specialistEmail);
    if (targetStaffEmail) {
        try {
            await sendViaResend({
                to: targetStaffEmail,
                subject: `Időpont törölve (${specialistName}): ${customerName} – ${formattedDate}`,
                html: `
                    <div style="font-family: Arial, sans-serif; max-width: 550px; padding: 20px; border: 1px solid #ddd; border-radius: 8px;">
                        <h3 style="color: #c0392b;">Időpont lemondva / törölve – Golden Glow</h3>
                        <p><strong>Szakember:</strong> ${specialistName}</p>
                        <p><strong>Vendég neve:</strong> ${customerName}</p>
                        <p><strong>Szolgáltatás:</strong> ${serviceName || 'Kezelés'}</p>
                        <p><strong>Eredeti időpont:</strong> ${formattedDate}</p>
                    </div>
                `
            });
        } catch (err) {
            console.error('Szakember lemondó e-mail hiba:', err);
        }
    }
}

async function sendReviewRequestEmail({ to, customerName, serviceName, token }) {
    const baseUrl = normalizeBaseUrl(process.env.FRONTEND_URL || FRONTEND_BASE_URL);
    const reviewUrl = `${baseUrl}/velemeny.html?token=${encodeURIComponent(token)}`;

    await sendViaResend({
        to,
        subject: 'Hogy tetszett a kezelés? – Golden Glow',
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 550px; margin: auto; border: 1px solid #d4af37; border-radius: 10px; padding: 24px; background: #181818; color: #f5f5f5;">
                <h2 style="color: #d4af37; text-align: center; letter-spacing: 1px;">GOLDEN GLOW</h2>
                <p>Kedves <strong>${customerName || 'Vendégünk'}</strong>!</p>
                <p>Köszönjük, hogy ellátogattál hozzánk (<strong>${serviceName || 'szolgáltatás'}</strong>). Nagyon örülnénk egy rövid visszajelzésnek!</p>
                <div style="text-align: center; margin: 20px 0;">
                    <a href="${reviewUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 12px 20px; background: #d4af37; color: #121212; text-decoration: none; font-weight: bold; border-radius: 6px;">Értékelés megadása</a>
                </div>
                <p style="font-size: 0.85rem; color: #bbbbbb;">
                    A visszajelzés önkéntes, és csak jóváhagyás után jelenik meg (keresztnévvel és vezetéknév-kezdőbetűvel). A link 14 napig érvényes.
                </p>
            </div>
        `
    });
}

module.exports = {
    sendBookingEmails,
    sendCancellationEmail,
    sendReviewRequestEmail
};
