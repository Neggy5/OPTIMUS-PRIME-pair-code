import express from 'express';
import fs from 'fs';
import pino from 'pino';
import { 
    makeWASocket, 
    useMultiFileAuthState, 
    delay, 
    makeCacheableSignalKeyStore, 
    Browsers, 
    jidNormalizedUser, 
    fetchLatestBaileysVersion 
} from '@whiskeysockets/baileys';
import pn from 'awesome-phonenumber';

const router = express.Router();

/**
 * Purges session directories to prevent credential conflicts.
 */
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

    // Ensure a clean state for the new request
    await removeFile(dirs);
    
    if (!num) return res.status(400).send({ code: "Number Required" });

    // Clean and validate the phone number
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
                // ✅ FIX 1: Use a specific, modern browser string to bypass security blocks
                browser: ["Ubuntu", "Chrome", "110.0.5481.177"],
                markOnlineOnConnect: false, // Set to false to reduce initial handshake noise
                connectTimeoutMs: 60000,
                defaultQueryTimeoutMs: 0,
            });

            // Track if the code has been sent to prevent multiple responses
            let codeSent = false;

            OptimusPrime.ev.on('connection.update', async (update) => {
                const { connection, lastDisconnect } = update;

                // ✅ FIX 2: Trigger code request during the 'connecting' phase
                if (connection === 'connecting') {
                    if (!OptimusPrime.authState.creds.registered && !codeSent) {
                        codeSent = true;
                        
                        // ✅ FIX 3: 10-second "Jitter" delay to stabilize the handshake
                        console.log(`[System] Initializing Matrix Link for ${num}...`);
                        await delay(10000); 

                        try {
                            let code = await OptimusPrime.requestPairingCode(num);
                            code = code?.match(/.{1,4}/g)?.join('-') || code;
                            
                            if (!res.headersSent) {
                                res.send({ code });
                                console.log(`📡 Code Generated for ${num}: ${code}`);
                            }
                        } catch (error) {
                            console.error('❌ Pairing Request Failed:', error);
                            if (!res.headersSent) {
                                res.status(503).send({ code: 'MAINFRAME BUSY - RETRY' });
                            }
                        }
                    }
                }

                if (connection === 'open') {
                    console.log("🚛 Optimus Prime: Online. Roll out!");
                    
                    try {
                        await delay(5000); // Allow time for sync
                        const sessionFile = fs.readFileSync(dirs + '/creds.json');
                        const userJid = jidNormalizedUser(OptimusPrime.user.id);

                        // 1. Send the Session File
                        await OptimusPrime.sendMessage(userJid, {
                            document: sessionFile,
                            mimetype: 'application/json',
                            fileName: 'creds.json'
                        });

                        // 2. Branding Message
                        const welcomeMsg = `🚛 *OPTIMUS PRIME MD V2.0* 🚛\n` +
                                         `_“Freedom is the right of all sentient beings.”_\n\n` +
                                         `┏━━━━━━━━━━━━━━┓\n` +
                                         `┃  ✨ *STATUS:* Connected\n` +
                                         `┃  🛠️ *ENGINE:* Baileys\n` +
                                         `┃  🛡️ *SECURITY:* Encrypted\n` +
                                         `┗━━━━━━━━━━━━━━┛\n\n` +
                                         `📢 *Official Channel:* https://whatsapp.com/channel/0029VbCUOf389inrrurd6n1z\n\n` +
                                         `*©2026 𝑂𝑃𝑇𝐼𝑀𝑈𝑆 𝑃𝑅𝐼𝑀𝐸*`;

                        await OptimusPrime.sendMessage(userJid, { text: welcomeMsg });

                        // 3. Security Warning
                        const warningMsg = `⚠️ *PROTOCOL WARNING* ⚠️\n\n` +
                                         `The file sent above is your *Session Credential*.\n` +
                                         `Do *NOT* share it. If leaked, others can control your WhatsApp.\n\n` +
                                         `_Session cleanup initiated for safety..._`;

                        await OptimusPrime.sendMessage(userJid, { text: warningMsg });

                        await delay(2000);
                        OptimusPrime.end(); // Properly close the socket after completion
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

            OptimusPrime.ev.on('creds.update', saveCreds);
        } catch (err) {
            console.error("Matrix Critical Error:", err);
            if (!res.headersSent) res.status(500).send({ code: 'Critical Error' });
        }
    }

    await initiateSession();
});

export default router;
