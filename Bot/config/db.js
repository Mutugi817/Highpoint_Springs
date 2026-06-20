import mysql from 'mysql2/promise'
class DatabaseService {
    constructor() {
        this.pool = mysql.createPool({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            waitForConnections: true,
            connectionLimit: 10,
            queueLimit: 0
        });
    }

    async initialize() {
        try {
            const connection = await this.pool.getConnection();
            
            await connection.execute(`
                CREATE TABLE IF NOT EXISTS users (
                    phone_number VARCHAR(50) PRIMARY KEY,
                    first_interaction TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            `);

            await connection.execute(`
                CREATE TABLE IF NOT EXISTS messages (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    phone_number VARCHAR(50),
                    role ENUM('user', 'model'),
                    content TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (phone_number) REFERENCES users(phone_number)
                )
            `);

            await connection.execute(`
                CREATE TABLE IF NOT EXISTS orders (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    phone_number VARCHAR(50),
                    order_details TEXT,
                    status VARCHAR(20) DEFAULT 'Pending',
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            `);

            // NEW: Feedbacks table for customer ratings
            await connection.execute(`
                CREATE TABLE IF NOT EXISTS feedbacks (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    phone_number VARCHAR(50),
                    rating_text TEXT,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
            `);

            console.log("✅ [DB] Database connected. All tables verified (Users, Messages, Orders, Feedbacks).");
            connection.release();
        } catch (error) {
            console.error("❌ [DB] Initialization failed:", error);
            process.exit(1); 
        }
    }

    async isNewUser(phoneNumber) {
        const [rows] = await this.pool.execute(
            `SELECT phone_number FROM users WHERE phone_number = ?`, 
            [phoneNumber]
        );
        if (rows.length === 0) {
            await this.pool.execute(`INSERT INTO users (phone_number) VALUES (?)`, [phoneNumber]);
            return true;
        }
        return false;
    }

    async saveMessage(phoneNumber, role, content) {
        await this.pool.execute(
            `INSERT INTO messages (phone_number, role, content) VALUES (?, ?, ?)`,
            [phoneNumber, role, content]
        );
    }

    async saveOrder(phoneNumber, orderDetails) {
        await this.pool.execute(
            `INSERT INTO orders (phone_number, order_details) VALUES (?, ?)`,
            [phoneNumber, orderDetails]
        );
        console.log(`📦 [DB] New Order Saved for ${phoneNumber}: ${orderDetails}`);
    }

    async saveFeedback(phoneNumber, ratingDetails) {
        await this.pool.execute(
            `INSERT INTO feedbacks (phone_number, rating_text) VALUES (?, ?)`,
            [phoneNumber, ratingDetails]
        );
        console.log(`⭐ [DB] New Rating Saved for ${phoneNumber}: ${ratingDetails}`);
    }

    async getChatHistory(phoneNumber) {
        const [rows] = await this.pool.execute(
            `SELECT role, content FROM messages WHERE phone_number = ? ORDER BY created_at DESC LIMIT 20`, 
            [phoneNumber]
        );
        
        return rows.reverse().map(row => ({
            role: row.role,
            parts: [{ text: row.content }]
        }));
    }
}

export default DatabaseService