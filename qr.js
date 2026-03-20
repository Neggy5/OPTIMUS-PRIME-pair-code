import express from 'express';
import fs from 'fs';
import pino from 'pino';
import { makeWASocket, useMultiFileAuthState, makeCacheableSignalKeyStore, Browsers, jidNormalizedUser, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import { delay } from '@whiskeysockets/baileys';
import QRCode from 'qrcode';

const router = express.Router();

function removeFile(FilePath) {
    try {
        if (!fs.existsSync(FilePath)) return false;
        fs.rmSync(FilePath, { recursive: true, force: true });
        return true;
    } catch (e) {
        console.error('Error removing file:', e);
        return false;
    }
}

router.get('/', async (req, res) => {
    const sessionId = Date.now().toString() + Math.random().toString(36).substr(2, 9);
    const dirs = `./qr_sessions/session_${sessionId}`;

    if (!fs.existsSync('./qr_sessions')) {
        fs.mkdirSync('./qr_sessions', { recursive: true });
    }

    async function initiateSession() {
        if (!fs.existsSync(dirs)) fs.mkdirSync(dirs, { recursive: true });

        const { state, saveCreds } = await useMultiFileAuthState(dirs);

        try {
            const { version } = await fetchLatestBaileysVersion();
            let qrGenerated = false;
            let responseSent = false;

            const handleQRCode = async (qr) => {
                if (qrGenerated || responseSent) return;
                qrGenerated = true;
                try {
                    const qrDataURL = await QRCode.toDataURL(qr, {
                        errorCorrectionLevel: 'M',
                        margin: 1,
                        color: { dark: '#000000', light: '#FFFFFF' }
                    });

                    if (!responseSent) {
                        responseSent = true;
                        await res.send({ 
                            qr: qrDataURL, 
                            message: '🚛 OPTIMUS PRIME: Scan to Initialize!',
                            instructions: [
                                '1. Open WhatsApp > Linked Devices',
                                '2. Tap "Link a Device"',
                                '3. Scan the Matrix above'
                            ]
                        });
                    }
                } catch (qrError) {
                    if (!responseSent) {
                        responseSent = true;
                        res.status(500).send({ code: 'Failed to generate QR code' });
                    }
                }
            };

            const socketConfig = {
                version,
                logger: pino({ level: 'silent' }),
                browser: Browsers.macOS('Desktop'),
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" })),
                },
                markOnlineOnConnect: false,
                defaultQueryTimeoutMs: 60000,
            };

            let sock = makeWASocket(socketConfig);

            const handleConnectionUpdate = async (update) => {
                const { connection, lastDisconnect, qr } = update;

                if (qr && !qrGenerated) await handleQRCode(qr);

                if (connection === 'open') {
                    console.log('🚛 Optimus Prime: Online. Roll out!');
                    
                    try {
                        const sessionFile = fs.readFileSync(dirs + '/creds.json');
                        const userJid = sock.authState.creds.me ? jidNormalizedUser(sock.authState.creds.me.id) : null;
                            
                        if (userJid) {
                            // 1. Send Session File
                            await sock.sendMessage(userJid, {
                                document: sessionFile,
                                mimetype: 'application/json',
                                fileName: 'creds.json'
                            });
                            
                            // 2. New Redesigned Branding Message (Replaced YouTube with WhatsApp Links)
                            const welcomeMsg = `🚛 *OPTIMUS PRIME MD V2.0* 🚛\n` +
                                             `_“Freedom is the right of all sentient beings.”_\n\n` +
                                             `┏━━━━━━━━━━━━━━┓\n` +
                                             `┃  ✨ *STATUS:* Connected\n` +
                                             `┃  🛠️ *ENGINE:* Baileys\n` +
                                             `┃  🛡️ *SECURITY:* Encrypted\n` +
                                             `┗━━━━━━━━━━━━━━┛\n\n` +
                                             `📢 *Official Channel:*\nhttps://whatsapp.com/channel/0029VbCUOf389inrrurd6n1z\n\n` +
                                             `👥 *Support Group:*\nhttps://chat.whatsapp.com/DdZI3H1EFeOJs9TCIyVyXa\n\n` +
                                             `*©2025 𝑂𝑃𝑇𝐼𝑀𝑈𝑆 𝑃𝑅𝐼𝑀𝐸*`;

                            await sock.sendMessage(userJid, { text: welcomeMsg });
                            
                            // 3. Redesigned Warning Message
                            const warningMsg = `⚠️ *PROTOCOL WARNING* ⚠️\n\n` +
                                             `The file sent above is your *Session Credential*.\n` +
                                             `Do *NOT* share it. If leaked, others can access your chats.\n\n` +
                                             `_Autobots, fall back! Session cleanup initiated..._`;

                            await sock.sendMessage(userJid, { text: warningMsg });
                        }
                    } catch (error) {
                        console.error("Error sending deployment messages:", error);
                    }
                    
                    setTimeout(() => {
                        removeFile(dirs);
                        console.log('✅ Session cleanup complete.');
                    }, 15000);
                }

                if (connection === 'close') {
                    const statusCode = lastDisconnect?.error?.output?.statusCode;
                    if (statusCode === 401) {
                        removeFile(dirs);
                    } else if (statusCode !== 408) {
                        // Attempt reconnect for stream errors
                        setTimeout(() => initiateSession(), 3000);
                    }
                }
            };

            sock.ev.on('connection.update', handleConnectionUpdate);
            sock.ev.on('creds.update', saveCreds);

            setTimeout(() => {
                if (!responseSent) {
                    responseSent = true;
                    res.status(408).send({ code: 'QR generation timeout' });
                    removeFile(dirs);
                }
            }, 45000);

        } catch (err) {
            if (!res.headersSent) res.status(503).send({ code: 'Service Unavailable' });
            removeFile(dirs);
        }
    }

    await initiateSession();
});

process.on('uncaughtException', (err) => {
    let e = String(err);
    if (e.includes("conflict") || e.includes("not-authorized") || e.includes("timeout")) return;
    console.log('Caught exception: ', err);
});

export default router;