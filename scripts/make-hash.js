// يولّد هاش (bcrypt) لكلمة مرور الأدمن
// الاستخدام: npm run hash  ثم اكتب كلمة المرور عند الطلب
const bcrypt = require("bcryptjs");
const readline = require("readline");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question("اكتب كلمة مرور الأدمن التي تريدها: ", (pass) => {
  const hash = bcrypt.hashSync(pass, 10);
  console.log("\nانسخ السطر التالي كاملاً وضعه في ملف .env:\n");
  console.log(`ADMIN_PASS_HASH=${hash}\n`);
  rl.close();
});
