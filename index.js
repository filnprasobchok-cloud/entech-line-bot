// ============================================
// น้องเอ็นเทค บอท - LINE Notify Relay Bot
// ============================================
// หลักการทำงาน:
// 1. Film (หรือคนที่อยู่ใน whitelist) พิมพ์ข้อความคุยกับบอทแบบส่วนตัว (1:1)
// 2. บอทเช็คสิทธิ์ผู้ส่ง ถ้าผ่าน -> ส่งข้อความนั้นต่อเข้ากลุ่ม LINE ที่กำหนดไว้ทันที
// 3. ถ้าพิมพ์ขึ้นต้นด้วย #แท็ก จะเลือกส่งไปกลุ่มเฉพาะทางตาม GROUP_MAP
//    เช่น "#ขนส่ง รถทะเบียน กข-1234 ถึงจุดหมายแล้ว" -> ส่งเข้ากลุ่ม "ขนส่ง"
//    ถ้าไม่ใส่แท็ก -> ส่งเข้ากลุ่มหลัก (DEFAULT_GROUP_ID)
// ============================================

require('dotenv').config();
const express = require('express');
const line = require('@line/bot-sdk');

// ---------- ตั้งค่าการเชื่อมต่อ LINE ----------
const config = {
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
  channelSecret: process.env.LINE_CHANNEL_SECRET,
};

// ---------- รายชื่อผู้มีสิทธิ์สั่งงานบอท (User ID) ----------
// ใส่ User ID ของ Film และคนที่อนุญาต คั่นด้วย comma ใน .env
// เช่น ALLOWED_USER_IDS=Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx,Uyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy
const ALLOWED_USER_IDS = (process.env.ALLOWED_USER_IDS || '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

// ---------- กลุ่มปลายทาง ----------
const DEFAULT_GROUP_ID = process.env.DEFAULT_GROUP_ID || '';

// GROUP_MAP เป็น JSON string ใน .env เช่น
// GROUP_MAP={"ขนส่ง":"Cxxxxxxxx","amway":"Cyyyyyyyy"}
let GROUP_MAP = {};
try {
  GROUP_MAP = JSON.parse(process.env.GROUP_MAP || '{}');
} catch (e) {
  console.error('GROUP_MAP ใน .env ไม่ใช่ JSON ที่ถูกต้อง:', e.message);
}

const BOT_PREFIX = '📢 น้องเอ็นเทคแจ้งข่าว:\n';

const app = express();
const client = new line.Client(config);

// ---------- Webhook หลัก ----------
app.post('/webhook', line.middleware(config), (req, res) => {
  Promise.all(req.body.events.map(handleEvent))
    .then((result) => res.json(result))
    .catch((err) => {
      console.error('Webhook error:', err);
      res.status(500).end();
    });
});

// ---------- Health check (Render ต้องการให้มี route ตอบกลับ) ----------
app.get('/', (req, res) => {
  res.send('น้องเอ็นเทค บอท กำลังทำงานอยู่ครับ 🤖');
});

async function handleEvent(event) {
  // Log group id เอาไว้ช่วยตอนตั้งค่าครั้งแรก (ดูได้จาก server logs)
  if (event.source && event.source.type === 'group') {
    console.log('>>> ข้อความจากกลุ่ม, Group ID คือ:', event.source.groupId);
  }

  // สนใจเฉพาะข้อความตัวอักษรที่ส่งมาแบบแชทส่วนตัว (1:1)
  if (
    event.type !== 'message' ||
    event.message.type !== 'text' ||
    event.source.type !== 'user'
  ) {
    return Promise.resolve(null);
  }

  const senderId = event.source.userId;
  console.log('ได้รับข้อความจาก User ID:', senderId);

  // ---------- เช็คสิทธิ์ผู้ส่ง ----------
  if (!ALLOWED_USER_IDS.includes(senderId)) {
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: `ขออภัยครับ คุณยังไม่มีสิทธิ์ใช้งานบอทนี้\nUser ID ของคุณคือ: ${senderId}\n(ส่ง ID นี้ให้แอดมินเพื่อขอสิทธิ์)`,
    });
  }

  const rawText = event.message.text.trim();

  // ---------- แยกแท็กกลุ่มปลายทาง ----------
  let targetGroupId = DEFAULT_GROUP_ID;
  let messageToSend = rawText;
  let targetLabel = 'กลุ่มหลัก';

  if (rawText.startsWith('#')) {
    const spaceIndex = rawText.indexOf(' ');
    if (spaceIndex > -1) {
      const tag = rawText.substring(1, spaceIndex).trim();
      const rest = rawText.substring(spaceIndex + 1).trim();
      if (GROUP_MAP[tag]) {
        targetGroupId = GROUP_MAP[tag];
        messageToSend = rest;
        targetLabel = `กลุ่ม "${tag}"`;
      }
    }
  }

  if (!targetGroupId) {
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: 'ยังไม่ได้ตั้งค่ากลุ่มปลายทางเลยครับ กรุณาตั้งค่า DEFAULT_GROUP_ID หรือ GROUP_MAP ก่อน',
    });
  }

  if (!messageToSend) {
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: 'ข้อความว่างเปล่าครับ พิมพ์ข้อความต่อท้ายแท็กด้วยนะครับ',
    });
  }

  // ---------- ส่งข้อความเข้ากลุ่มปลายทาง ----------
  try {
    await client.pushMessage(targetGroupId, {
      type: 'text',
      text: BOT_PREFIX + messageToSend,
    });

    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: `ส่งข้อความไปที่ ${targetLabel} เรียบร้อยแล้วครับ ✅`,
    });
  } catch (err) {
    console.error('ส่งข้อความไม่สำเร็จ:', err);
    return client.replyMessage(event.replyToken, {
      type: 'text',
      text: 'ส่งข้อความไม่สำเร็จครับ ลองตรวจสอบว่าบอทยังอยู่ในกลุ่มปลายทางหรือไม่',
    });
  }
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`น้องเอ็นเทค บอท รันอยู่ที่พอร์ต ${PORT}`);
});
