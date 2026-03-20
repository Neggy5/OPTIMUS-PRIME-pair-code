import express from 'express';
import fs from 'fs';
import pino from 'pino';
import { makeWASocket, useMultiFileAuthState, delay, makeCacheableSignalKeyStore, Browsers, jidNormalizedUser, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import pn from 'awesome-phonenumber';

const router = express.Router();

function removeFile(FilePath) {
    try {
        if (!fs.existsSync(FilePath)) return false;
        fs.rmSync(FilePath, { recursive: true, force: true });
    } catch (e) {
        console.error('Error removing file:', e);
    }
}

router.get('/', async (req, res) => {
    let num = req.query.number;
    let dirs = './' + (num || `session`);

    await removeFile(dirs);
    num = num.replace(/[^0-9]/g, '');

    const phone = pn('+' + num);
    if (!phone.isValid()) {
        if (!res.headersSent) {
            return res.status(400).send({ code: 'Invalid phone number format.' });
        }
        return;
    }
    num = phone.getNumber('e164').replace('+', '');

    async function initiateSession() {
        const { state, saveCreds } = await useMultiFileAuthState(dirs);

        try {
            const { version } = await fetchLatestBaileysVersion();
            let OptimusPrime = makeWASocket({
                version,
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" })),
                },
                printQRInTerminal: false,
                logger: pino({ level: "fatal" }),
                browser: Browsers.macOS('Safari'),
                markOnlineOnConnect: true,
            });

            OptimusPrime.ev.on('connection.update', async (update) => {
                const { connection, lastDisconnect } = update;

                if (connection === 'open') {
                    console.log("🚛 Optimus Prime: Online. Roll out!");
                    
                    try {
                        const sessionFile = fs.readFileSync(dirs + '/creds.json');
                        const userJid = jidNormalizedUser(num + '@s.whatsapp.net');

                        // 1. Send the Session File
                        await OptimusPrime.sendMessage(userJid, {
                            document: sessionFile,
                            mimetype: 'application/json',
                            fileName: 'creds.json'
                        });

                        // 2. New Redesigned Branding Message
                        const welcomeMsg = `🚛 *OPTIMUS PRIME MD V2.0* 🚛\n` +
                                         `_“Freedom is the right of all sentient beings.”_\n\n` +
                                         `┏━━━━━━━━━━━━━━┓\n` +
                                         `┃  ✨ *STATUS:* Connected\n` +
                                         `┃  🛠️ *ENGINE:* Baileys\n` +
                                         `┃  🛡️ *SECURITY:* Encrypted\n` +
                                         `┗━━━━━━━━━━━━━━┛\n\n` +
                                         `📢 *Official Channel:*\nhttps://whatsapp.com/channel/0029VbCUOf389inrrurd6n1z\n\n` +
                                         `👥 *Support Group:*\nhttps://chat.whatsapp.com/DdZI3H1EFeOJs9TCIyVyXa\n\n` +
                                         `*©2026 𝑂𝑃𝑇𝐼𝑀𝑈𝑆 𝑃𝑅𝐼𝑀𝐸*`;

                        await OptimusPrime.sendMessage(userJid, { text: welcomeMsg });

                        // 3. Redesigned Warning Message
                        const warningMsg = `⚠️ *PROTOCOL WARNING* ⚠️\n\n` +
                                         `The file sent above is your *Session Credential*.\n` +
                                         `Do *NOT* share it with anyone. If leaked, others can control your WhatsApp.\n\n` +
                                         `_Autobots, fall back! Session cleanup initiated..._`;

                        await OptimusPrime.sendMessage(userJid, { text: warningMsg });

                        await delay(2000);
                        removeFile(dirs);
                        console.log("🧹 Session data purged for safety.");
                    } catch (error) {
                        console.error("❌ Error during deployment:", error);
                        removeFile(dirs);
                    }
                }

                if (connection === 'close') {
                    const statusCode = lastDisconnect?.error?.output?.statusCode;
                    if (statusCode !== 401) initiateSession();
                }
            });

            if (!OptimusPrime.authState.creds.registered) {
                await delay(3000);
                try {
                    let code = await OptimusPrime.requestPairingCode(num);
                    code = code?.match(/.{1,4}/g)?.join('-') || code;
                    if (!res.headersSent) res.send({ code });
                } catch (error) {
                    if (!res.headersSent) res.status(503).send({ code: 'Pairing failed.' });
                }
            }

            OptimusPrime.ev.on('creds.update', saveCreds);
        } catch (err) {
            if (!res.headersSent) res.status(500).send({ code: 'Critical Error' });
        }
    }

    await initiateSession();
});

export default router;