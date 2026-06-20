import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState } from "@whiskeysockets/baileys";
import pino from "pino";
import db from './db.js'
export class WhatsAppBot {
    constructor(dbService, aiService) {
        this.db = dbService;
        this.ai = aiService;
        this.sock = null;
    }

    async connect() {
        const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
        const { version, isLatest } = await fetchLatestBaileysVersion();
        
        console.log(`✅ [WA] Using WA v${version.join('.')}, isLatest: ${isLatest}`);

        this.sock = makeWASocket({
            version,
            auth: state,
            printQRInTerminal: false, 
            logger: pino({ level: 'silent' }), 
            generateHighQualityLinkPreview: true
        });

        this.sock.ev.on('connection.update', (update) => this.handleConnectionUpdate(update));
        this.sock.ev.on('creds.update', saveCreds);
        this.sock.ev.on('messages.upsert', (m) => this.handleIncomingMessage(m));
    }

    handleConnectionUpdate(update) {
        const { connection, lastDisconnect, qr } = update;
        
        if (qr) {
            console.log('\n==================================================');
            console.log('📱 SCAN THIS QR CODE WITH YOUR WHATSAPP DEVICE 📱');
            console.log('==================================================\n');
            qrcode.generate(qr, { small: true });
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log(`⚠️ [WA] Connection closed. Reconnecting: ${shouldReconnect}`);
            if (shouldReconnect) {
                this.connect();
            } else {
                console.log('❌ [WA] Logged out. Delete "auth_info_baileys" and scan again.');
            }
        } else if (connection === 'open') {
            console.log('✅ [WA] Connected to WhatsApp Server successfully!');
        }
    }

    async handleIncomingMessage(m) {
        try {
            const msg = m.messages[0];
            
            if (!msg.message || msg.key.fromMe || msg.key.remoteJid === 'status@broadcast') return;

            const senderJid = msg.key.remoteJid;
            const phoneNumber = senderJid.split('@')[0];

            const messageType = Object.keys(msg.message)[0];
            let incomingText = '';
            
            if (messageType === 'conversation') {
                incomingText = msg.message.conversation;
            } else if (messageType === 'extendedTextMessage') {
                incomingText = msg.message.extendedTextMessage.text;
            } else {
                return; 
            }

            if (!incomingText) return;
            console.log(`\n📩 [User ${phoneNumber}]: ${incomingText}`);

            const isNew = await this.db.isNewUser(phoneNumber);
            if (isNew) {
                const greeting = `*Hi, I'm your Juja Springs WhatsApp AI assistant!* 💧\n\nWhat would you like me to help you with today?\n_Tip: Ask me about prices, place an order, or speak to a manager._`;
                await this.sock.sendMessage(senderJid, { text: greeting });
                await this.db.saveMessage(phoneNumber, 'model', greeting);
                return; 
            }

            await this.sock.sendPresenceUpdate('composing', senderJid);
            
            const history = await this.db.getChatHistory(phoneNumber);
            let aiReply = await this.ai.generateReply(incomingText, history);
            
            await this.db.saveMessage(phoneNumber, 'user', incomingText);

            // --- FEATURE PARSING --- //
            let systemNote = "";

            // 1. Order Logging Feature
            const orderMatch = aiReply.match(/\[SAVE_ORDER:(.*?)\]/);
            if (orderMatch) {
                const orderDetails = orderMatch[1].trim();
                await this.db.saveOrder(phoneNumber, orderDetails);
                aiReply = aiReply.replace(orderMatch[0], '').trim();
                systemNote += "\n\n✅ _*System Note:* Your order has been securely logged. To pay via M-PESA, use Buy Goods Till Number *555555*._";
            }

            // 2. Feedback Logging Feature (NEW)
            const ratingMatch = aiReply.match(/\[SAVE_RATING:(.*?)\]/);
            if (ratingMatch) {
                const ratingDetails = ratingMatch[1].trim();
                await this.db.saveFeedback(phoneNumber, ratingDetails);
                aiReply = aiReply.replace(ratingMatch[0], '').trim();
            }

            // 3. Support Escalation Feature
            if (aiReply.includes('[ESCALATE]')) {
                aiReply = aiReply.replace('[ESCALATE]', '').trim();
                systemNote += "\n\n⚠️ _*System Note:* A human manager has been alerted and will review this chat shortly._";
            }

            // 4. Contact Tag
            if (aiReply.includes('[SEND_CONTACT]')) {
                const vcard = 'BEGIN:VCARD\nVERSION:3.0\nFN:Juja Springs Manager\nORG:Juja Springs Water;\nTEL;type=CELL;type=VOICE;waid=254700000000:+254 700 000000\nEND:VCARD';
                await this.sock.sendMessage(senderJid, { contacts: { displayName: 'Manager', contacts: [{ vcard }] }});
                aiReply = aiReply.replace('[SEND_CONTACT]', '').trim();
            }
            
            // 5. PDF Tag
            if (aiReply.includes('[SEND_PDF]')) {
                const pdfUrl = "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"; 
                await this.sock.sendMessage(senderJid, { document: { url: pdfUrl }, mimetype: 'application/pdf', fileName: 'Price_List.pdf', caption: 'Here is our price list!' });
                aiReply = aiReply.replace('[SEND_PDF]', '').trim();
            }

            // 6. Image Tag
            if (aiReply.includes('[SEND_IMAGE]')) {
                const imageUrl = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a6/Water_drop_on_a_leaf.jpg/800px-Water_drop_on_a_leaf.jpg";
                await this.sock.sendMessage(senderJid, { image: { url: imageUrl }, caption: 'Here is our location in Juja!' });
                aiReply = aiReply.replace('[SEND_IMAGE]', '').trim();
            }

            // Append any system notes generated by tags
            aiReply += systemNote;

            // Save the finalized bot response to DB memory
            await this.db.saveMessage(phoneNumber, 'model', aiReply);

            // Send to user
            if (aiReply.length > 0) {
                await this.sock.sendMessage(senderJid, { text: aiReply });
            }
            
            await this.sock.sendPresenceUpdate('paused', senderJid);

        } catch (error) {
            console.error("❌ [WA] Message Handling Error:", error);
        }
    }
}