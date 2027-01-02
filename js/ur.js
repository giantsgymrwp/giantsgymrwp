// The members app in Urdu. The app itself is written in English; when the member picks Urdu, this file swaps each
// piece of text on the screen for the Urdu line below, as it is drawn. A line with no Urdu here simply stays in English.
// What people write (chats, trainers' notes, names) is never touched, and the payment receipt stays in English.
// Lines are "English || Urdu". {} is a number, name or date; {1} {2} in the Urdu put them in another order; (s) is an optional s.
const UR_ON = (() => { try { return localStorage.getItem('gg-m-lang') === 'ur' && !/[?&]self/.test(location.search); } catch (_) { return false; } })();
function setAppLang(l) {
  try { localStorage.setItem('gg-m-lang', l); localStorage.setItem('gg-m-dietlang', l); localStorage.setItem('gg-m-langask', '1'); } catch (_) {}
  try { if (MB.tab === 'training' && MB.sub) sessionStorage.setItem('gg-m-sub', MB.sub); } catch (_) {}
  if (MB.data) location.hash = MB.page || MB.tab;       // opens on the same screen
  location.reload();
}
const UR_LINES = `
Home || ہوم
Training || ٹریننگ
Food || غذا
Progress || پیش رفت
More || مزید
All || سب
Receipts || رسیدیں
Notifications || اطلاعات
Notification || اطلاع
My visits || میری حاضری
Ask the clinic || کلینک سے پوچھیں
My trainer || میرا ٹرینر
Gym Reception || جم ریسیپشن
Messages || پیغامات
Feedback || رائے
Timings and contact || اوقات اور رابطہ
My details || میری تفصیلات
Installed! Open Giants Gym from your home screen. || انسٹال ہو گئی! اب Giants Gym اپنی ہوم اسکرین سے کھولیں۔
Hide || چھپائیں
Get the Giants Gym app || Giants Gym ایپ لگائیں
Opens from your home screen like any app. No Play Store needed. || عام ایپ کی طرح ہوم اسکرین سے کھلتی ہے۔ پلے اسٹور کی ضرورت نہیں۔
Install || انسٹال کریں
Install the app || ایپ انسٹال کریں
Open this page in || یہ صفحہ کھولیں:
(not inside WhatsApp or Chrome). || میں (واٹس ایپ یا کروم کے اندر نہیں)۔
In WhatsApp, tap ⋯ or the link and choose || واٹس ایپ میں ⋯ یا لنک دبائیں اور یہ چنیں:
Tap the || دبائیں:
button || بٹن
at the bottom of the screen. || (اسکرین کے نیچے)
Scroll down and tap || نیچے جائیں اور یہ دبائیں:
, then || ، پھر
Open || کھولیں
from your home screen and sign in once. || اپنی ہوم اسکرین سے کھولیں اور ایک بار سائن اِن کریں۔
OK || ٹھیک ہے
If you opened it from WhatsApp, tap ⋮ and choose || اگر واٹس ایپ سے کھولی ہے تو ⋮ دبائیں اور یہ چنیں:
Tap the menu || مینو دبائیں
at the top right. || (اوپر دائیں طرف)
Tap || دبائیں:
or || یا
Back to the staff app || اسٹاف ایپ پر واپس
Member login || ممبر لاگ اِن
See your days left, receipts and training plan. || اپنے باقی دن، رسیدیں اور ٹریننگ پلان دیکھیں۔
Mobile number || موبائل نمبر
6-digit PIN || 6 ہندسوں کا پِن
Sign in || سائن اِن کریں
New to the app, or forgot your PIN? || ایپ پر نئے ہیں، یا پِن بھول گئے؟
Request my login || میرا لاگ اِن منگوائیں
Reception will send your PIN on WhatsApp. || ریسیپشن آپ کا پِن واٹس ایپ پر بھیجے گی۔
Visit our website: timings, WhatsApp and directions || ہماری ویب سائٹ: اوقات، واٹس ایپ اور راستہ
Enter the mobile number the gym has for you. Reception will send your PIN on WhatsApp. || وہ موبائل نمبر لکھیں جو جم کے پاس ہے۔ ریسیپشن آپ کا پِن واٹس ایپ پر بھیجے گی۔
Send request || درخواست بھیجیں
Enter your mobile number, e.g. 0300 1234567 || اپنا موبائل نمبر لکھیں، مثلاً 0300 1234567
Please ask at reception for your login. || لاگ اِن کے لیے ریسیپشن سے پوچھیں۔
Request sent ✓ || درخواست بھیج دی گئی ✓
If || اگر
is the number the gym has for you, reception will WhatsApp your PIN soon. || ہی وہ نمبر ہے جو جم کے پاس ہے، تو ریسیپشن جلد آپ کا پِن واٹس ایپ کرے گی۔
Not received anything by tomorrow? Ask at reception: your number may be different in our records. || کل تک کچھ نہ ملے تو ریسیپشن سے پوچھیں، ہو سکتا ہے ہمارے ریکارڈ میں آپ کا نمبر مختلف ہو۔
Enter your mobile number || اپنا موبائل نمبر لکھیں
The PIN is 6 digits || پِن 6 ہندسوں کا ہوتا ہے
Signing in… || سائن اِن ہو رہا ہے…
Mobile number or PIN is wrong. Ask at reception if you forgot your PIN. || موبائل نمبر یا پِن غلط ہے۔ پِن بھول گئے ہیں تو ریسیپشن سے پوچھیں۔
Your member login is switched off. Please ask at reception. || آپ کا ممبر لاگ اِن بند ہے۔ ریسیپشن سے پوچھیں۔
Couldn't load your details: {} || آپ کی تفصیلات نہیں کھل سکیں: {}
Try again || دوبارہ کوشش کریں
The app could not open. Check your internet, then try again. || ایپ نہیں کھل سکی۔ انٹرنیٹ دیکھیں، پھر دوبارہ کوشش کریں۔
Champ || چیمپئن
{} days in a row 🔥 Keep it going || مسلسل {} دن 🔥 اسی طرح جاری رکھیں
Good to see you again || آپ کو پھر دیکھ کر خوشی ہوئی
Assalam-o-Alaikum, || السلام علیکم،
Assalam-o-Alaikum || السلام علیکم
Messages, {} new || پیغامات، {} نئے
New message || نیا پیغام
Ending soon || جلد ختم
Ended || ختم
No plan || کوئی پلان نہیں
Awaiting approval || منظوری باقی
day(s) since it ended || دن ہو گئے ختم ہوئے
Last day today || آج آخری دن
day(s) left || دن باقی
Your package || آپ کا پیکج
Membership card. Tap to {} || ممبرشپ کارڈ۔ دبائیں: {}
see your days left || باقی دن دیکھیں
show your member QR code || ممبر QR کوڈ دکھائیں
ONLINE || آن لائن
Member || ممبر
With us since {} || {} سے ہمارے ساتھ
Member since {} || {} سے ممبر
Ends {} || اختتام {}
Ended {} || {} کو ختم ہوا
Ends today || آج ختم
Ends tomorrow || کل ختم
Not started || شروع نہیں ہوا
Tap Get started to choose a package || پیکج چننے کے لیے ”شروع کریں“ دبائیں
No plan yet || ابھی کوئی پلان نہیں
Choose one below or ask at reception || نیچے سے چنیں یا ریسیپشن سے پوچھیں
Show this at reception || یہ ریسیپشن پر دکھائیں
Tap to turn back || واپس پلٹنے کے لیے دبائیں
My QR || میرا QR
Renew || تجدید کریں
Get started || شروع کریں
Get a plan || پلان لیں
My package || میرا پیکج
Invite || دعوت دیں
by {} || {} تک
{} due || {} واجب الادا
{} visit(s) this month || اس مہینے {} حاضریاں
{} weeks in a row || مسلسل {} ہفتے
Last 7 days || آخری 7 دن
{} this month || اس مہینے {}
Nutrition plan || غذائی پلان
of 7 · {} this month || دن، 7 میں سے · اس مہینے {}
of 7 || دن، 7 میں سے
Visits in the last 7 days || آخری 7 دن کی حاضری
Exercise videos || ورزش کی ویڈیوز
Food diary || فوڈ ڈائری
Log weight || وزن لکھیں
Quick actions || فوری کام
Open now, until {} || ابھی کھلا ہے، {} تک
Ladies’ timing now, until {} || ابھی لیڈیز کا وقت ہے، {} تک
Closed now, opens {} || ابھی بند ہے، کھلے گا: {}
Closed for today || آج کے لیے بند
Day {} || دن {}
Done. Well trained! || مکمل۔ بہت خوب!
{} of {} sets done || {2} میں سے {1} سیٹ مکمل
{} exercise(s), {} sets || {} ورزشیں، {} سیٹ
with {} || ٹرینر: {}
Continue || جاری رکھیں
Start || شروع کریں
Today's workout || آج کی ورزش
Today’s workout || آج کی ورزش
Your plan is waiting for you || آپ کا پلان آپ کا منتظر ہے
Start with a package || پیکج سے شروع کریں
Renew to open your plan, food diary and videos again. || اپنا پلان، فوڈ ڈائری اور ویڈیوز دوبارہ کھولنے کے لیے تجدید کریں۔
Choose one, pay online, and your plan is made for you. || ایک چنیں، آن لائن ادائیگی کریں، اور آپ کا پلان تیار ہوگا۔
See packages || پیکج دیکھیں
Your trainer || آپ کا ٹرینر
your trainer || آپ کا ٹرینر
{}, your trainer || {}، آپ کی ٹرینر
Your workout plan || آپ کا ورک آؤٹ پلان
{} is preparing it. It appears here once our medical supervisor has approved it. || {} کی طرف سے تیار ہو رہا ہے۔ ہمارے میڈیکل سپروائزر کی منظوری کے بعد یہاں آ جائے گا۔
✓ Personal training request sent. The trainer will contact you. || ✓ پرسنل ٹریننگ کی درخواست بھیج دی گئی۔ ٹرینر آپ سے رابطہ کرے گا۔
Want a plan made for you? || اپنے لیے خاص پلان چاہیے؟
A trainer designs it for your goal and our medical supervisor checks it. || ٹرینر آپ کے مقصد کے مطابق بناتا ہے اور ہمارے میڈیکل سپروائزر اسے چیک کرتے ہیں۔
Ask || پوچھیں
Message || پیغام
Gym gear and supplements || جم کا سامان اور سپلیمنٹس
Open Giants Gear, the gym shop || جم کی دکان Giants Gear کھولیں
Active until {} || {} تک فعال
{}: active until {} || {}: {} تک فعال
until {} || {} تک
Free for now || ابھی مفت
Free for now, until {} || ابھی مفت، {} تک
free until {} || {} تک مفت
Request sent || درخواست بھیج دی گئی
Every extra is unlocked for you || آپ کے لیے ہر سہولت کھلی ہے
Get your extras back || اپنی سہولتیں دوبارہ حاصل کریں
Your plan, your meals, your trainer: all in the app || آپ کا پلان، کھانے اور ٹرینر، سب ایپ میں
Get more from every workout || ہر ورزش سے زیادہ فائدہ
See what you can use || دیکھیں کیا کیا کھلا ہے
a month || ماہانہ
a month, || ماہانہ،
✓ Reception will confirm it. || ✓ ریسیپشن تصدیق کرے گی۔
Get {} || {} حاصل کریں
See what you get || دیکھیں کیا ملتا ہے
✓ Renewal request sent ({}). Reception will confirm it. || ✓ تجدید کی درخواست بھیج دی گئی ({})۔ ریسیپشن تصدیق کرے گی۔
✓ Package request sent. We will confirm your payment and tell you here. || ✓ پیکج کی درخواست بھیج دی گئی۔ ادائیگی کی تصدیق کر کے یہیں بتائیں گے۔
Reply from {} || جواب: {}
personal training || پرسنل ٹریننگ
Reply from the gym about your {} request || آپ کی {} درخواست پر جم کا جواب
Your renewal request is already sent. Reception will confirm it. || آپ کی تجدید کی درخواست پہلے ہی بھیجی جا چکی ہے۔ ریسیپشن تصدیق کرے گی۔
Workout plan || ورک آؤٹ پلان
Your trainer’s plan, day by day || ٹرینر کا بنایا ہوا پلان، دن بہ دن
Diet plan || غذائی پلان
Your meals, ticked off as you eat || آپ کے کھانے، کھاتے جائیں اور نشان لگائیں
Trainer messages || ٹرینر سے پیغامات
Ask about your plan any time || اپنے پلان کے بارے میں جب چاہیں پوچھیں
Reception messages || ریسیپشن سے پیغامات
Ask about fees, timings and lockers || فیس، اوقات اور لاکر کے بارے میں پوچھیں
Meals, calories & protein || کھانے، کیلوریز اور پروٹین
Workout log || ورک آؤٹ لاگ
Your sets and best lifts || آپ کے سیٹ اور بہترین وزن
Home workouts || گھر کی ورزشیں
Programs with a timer, no machines || ٹائمر والے پروگرام، مشین کے بغیر
How to do each exercise, English & اردو || ہر ورزش کا طریقہ، انگریزی اور اردو میں
Clinic consultation || کلینک سے مشورہ
Nutrition & training advice || غذا اور ٹریننگ کا مشورہ
Active · until {} || فعال · {} تک
Message trainer {} || ٹرینر {} کو پیغام بھیجیں
Train with me || میرے ساتھ ورزش کریں
Learn it first || پہلے سیکھیں
Follow the timer || ٹائمر کے ساتھ کریں
{} reps together || ساتھ مل کر {} ریپ
The full video || مکمل ویڈیو
The full video, {} min || مکمل ویڈیو، {} منٹ
The full video, {} min {} s || مکمل ویڈیو، {} منٹ {} سیکنڈ
The full video, {} s || مکمل ویڈیو، {} سیکنڈ
Video, {} min || ویڈیو، {} منٹ
Video, {} min {} s || ویڈیو، {} منٹ {} سیکنڈ
Video, {} s || ویڈیو، {} سیکنڈ
Form check || انداز کی جانچ
Send one set to your trainer || ایک سیٹ اپنے ٹرینر کو بھیجیں
Pick up your weight. It starts after 5 seconds. || وزن اٹھا لیں۔ 5 سیکنڈ بعد شروع ہوگا۔
Get into position. It starts after 5 seconds. || پوزیشن میں آ جائیں۔ 5 سیکنڈ بعد شروع ہوگا۔
Up || اوپر
Down || نیچے
Squeeze || سکیڑیں
Move || حرکت
Hold || روکیں
Slowly || آہستہ
Slowly down || آہستہ نیچے
Slowly back || آہستہ واپس
Slowly open || آہستہ کھولیں
Slowly close || آہستہ بند کریں
Halfway || آدھا ہو گیا
Last one || آخری بار
Ten seconds left || دس سیکنڈ باقی
of {} || {} میں سے
Stop here || یہیں روکیں
Go on || جاری کریں
Well done || شاباش
Stopped || رک گیا
No problem. Start again when you are ready. || کوئی بات نہیں۔ جب تیار ہوں، دوبارہ شروع کریں۔
Now do the other side. || اب دوسری طرف کریں۔
Do the other side || دوسری طرف کریں
Save this set || یہ سیٹ محفوظ کریں
All sets of this exercise are done || اس ورزش کے تمام سیٹ مکمل ہیں
How was that set? || یہ سیٹ کیسا رہا؟
Where did you feel it? || زور کہاں محسوس ہوا؟
Not sure || پتا نہیں
It hurt || درد ہوا
For your next set || آپ کے اگلے سیٹ کے لیے
Use it || یہی رکھیں
Change my answer || جواب بدلیں
Changed for your next sets || اگلے سیٹوں کے لیے بدل دیا گیا
Stop this exercise for today. || آج یہ ورزش روک دیں۔
Tell your trainer. If the pain stays or gets worse, see a doctor. || اپنے ٹرینر کو بتائیں۔ درد برقرار رہے یا بڑھے تو ڈاکٹر کو دکھائیں۔
Go up to {} kg. || {} کلو تک بڑھائیں۔
Go down to {} kg. || {} کلو تک کم کریں۔
Go up to plate {}. || پلیٹ {} تک بڑھائیں۔
Go down to plate {}. || پلیٹ {} تک کم کریں۔
Do 2 more reps. || 2 ریپ زیادہ کریں۔
Do 2 or 3 fewer reps. || 2 یا 3 ریپ کم کریں۔
Stay with this. || اسی پر رہیں۔
Move slower: take 3 seconds on the way back, and think about the muscle you train. || آہستہ کریں: واپسی میں 3 سیکنڈ لیں، اور اسی پٹھے پر دھیان دیں جس کی ورزش ہے۔
Keep the same clean form. || انداز ایسا ہی درست رکھیں۔
Every rep should look the same as the first one. || ہر ریپ پہلے ریپ جیسا ہونا چاہیے۔
Good. Try one more rep if your form stays clean. || اچھا ہے۔ انداز درست رہے تو ایک ریپ اور کریں۔
Side of the shoulders || کندھوں کی سائیڈ
Back of the shoulders || کندھوں کا پچھلا حصہ
Back of the upper arm || بازو کا پچھلا حصہ
Front of the upper arm || بازو کا اگلا حصہ
Sides of the back || کمر کی سائیڈیں
Middle of the back || کمر کا درمیانی حصہ
Bottom and back of the thighs || کولہے اور رانوں کا پچھلا حصہ
Bottom || کولہے
Bottom and side of the hips || کولہے اور ان کی سائیڈ
Back of the thighs || رانوں کا پچھلا حصہ
Front of the thighs || رانوں کا اگلا حصہ
Front of the hips || کولہوں کا اگلا حصہ
Front of the shoulder || کندھے کا اگلا حصہ
Thighs and bottom || رانیں اور کولہے
Stomach || پیٹ
Neck || گردن
Elbow || کہنی
Knee || گھٹنا
Only the arms || صرف بازو
Wrists or forearms || کلائی یا بازو کا نچلا حصہ
Shoulders or back || کندھے یا کمر
Back of the heel || ایڑی کا پچھلا حصہ
Push your shoulders down before you lift. Think “out”, not “up”. || اٹھانے سے پہلے کندھے نیچے کریں۔ وزن باہر لے جائیں، اوپر نہیں۔
Stand still and tighten your stomach. If you have to swing, go lighter. || سیدھے کھڑے رہیں اور پیٹ سخت رکھیں۔ جھولنا پڑے تو وزن کم کریں۔
Keep your shoulders away from your ears and move slower. || کندھے کانوں سے دور رکھیں اور آہستہ کریں۔
Tighten your stomach and keep your back still. || پیٹ سخت رکھیں اور کمر نہ ہلائیں۔
Keep your neck long and don’t push your head forward. Go a little lighter. || گردن سیدھی رکھیں اور سر آگے نہ نکالیں۔ وزن تھوڑا کم کریں۔
Tighten your stomach and bottom. Don’t lean back. || پیٹ اور کولہے سخت رکھیں۔ پیچھے نہ جھکیں۔
Keep your elbows still and close to you. Only the lower arm moves. || کہنیاں جسم کے قریب اور ساکن رکھیں۔ صرف بازو کا نچلا حصہ ہلے۔
Go lighter and slower. If the elbow still hurts, stop and tell your trainer. || وزن کم کریں اور آہستہ کریں۔ کہنی میں پھر بھی درد ہو تو رک جائیں اور ٹرینر کو بتائیں۔
Don’t open so far. Keep your shoulder blades back. || بازو اتنے زیادہ نہ کھولیں۔ کندھے پیچھے رکھیں۔
Keep a small bend in the elbows. Think of a hug, not a push. || کہنیوں میں تھوڑا سا موڑ رکھیں۔ گلے لگانے کی طرح کریں، دھکا نہ دیں۔
Pull your shoulder blades back and down. Keep your elbows a little closer to your body. || کندھے پیچھے اور نیچے رکھیں۔ کہنیاں جسم کے تھوڑا قریب رکھیں۔
Put your hands a little wider and bring your chest to the work. || ہاتھ تھوڑے کھلے رکھیں اور سینے سے زور لگائیں۔
Think of pulling your elbows down to your ribs. Your hands are only hooks. || کہنیوں کو پسلیوں کی طرف نیچے کھینچیں۔ ہاتھ صرف پکڑنے کے لیے ہیں۔
Pull your shoulders down first, then pull. || پہلے کندھے نیچے کریں، پھر کھینچیں۔
Start by pulling your elbows back. Squeeze your shoulder blades for one second. || پہلے کہنیاں پیچھے کھینچیں۔ ایک سیکنڈ کندھوں کو پیچھے سکیڑیں۔
Keep your back flat and your stomach tight. Go lighter. || کمر سیدھی اور پیٹ سخت رکھیں۔ وزن کم کریں۔
Keep your wrists straight and hold a little softer. || کلائیاں سیدھی رکھیں اور گرفت تھوڑی نرم کریں۔
Keep your elbows at your sides. Don’t swing. Go lighter. || کہنیاں جسم کے ساتھ رکھیں۔ جھولیں نہیں۔ وزن کم کریں۔
Push your hips back and keep your back flat. Keep the weight close. Go lighter. || کولہے پیچھے لے جائیں اور کمر سیدھی رکھیں۔ وزن جسم کے قریب رکھیں۔ وزن کم کریں۔
Bend your knees less and push your hips further back. || گھٹنے کم موڑیں اور کولہے زیادہ پیچھے لے جائیں۔
Keep your ribs down and stop when your body is straight. || پسلیاں نیچے رکھیں اور جسم سیدھا ہوتے ہی رک جائیں۔
Bring your heels closer to you and push through them. || ایڑیاں اپنے قریب لائیں اور انہی سے زور لگائیں۔
Make the movement smaller and keep your back still. || حرکت چھوٹی کریں اور کمر نہ ہلائیں۔
Point your toes forward and don’t roll your body back. || پاؤں کی انگلیاں سامنے رکھیں اور جسم پیچھے نہ گھمائیں۔
Keep your hips down on the pad and go lighter. || کولہے گدی پر جمے رکھیں اور وزن کم کریں۔
Relax your feet and move slower. || پاؤں ڈھیلے رکھیں اور آہستہ کریں۔
Go lighter and slower, without a kick. If the knee still hurts, stop and tell your trainer. || وزن کم کریں، آہستہ کریں اور جھٹکا نہ دیں۔ گھٹنے میں پھر بھی درد ہو تو رک جائیں اور ٹرینر کو بتائیں۔
Sit back against the pad and move only the lower leg. || گدی سے ٹیک لگائیں اور صرف ٹانگ کا نچلا حصہ ہلائیں۔
Chest up and stomach tight. Go only as low as your back stays flat. || سینہ اوپر اور پیٹ سخت رکھیں۔ اتنا ہی نیچے جائیں جتنا کمر سیدھی رہے۔
Push through your whole foot, with the knee over the toes. Go less deep. If it still hurts, stop and tell your trainer. || پورے پاؤں سے زور لگائیں، گھٹنا انگلیوں کی سیدھ میں رکھیں۔ کم نیچے جائیں۔ پھر بھی درد ہو تو رک جائیں اور ٹرینر کو بتائیں۔
Make the movement smaller and slower. If it still hurts, stop and tell your trainer. || حرکت چھوٹی اور آہستہ کریں۔ پھر بھی درد ہو تو رک جائیں اور ٹرینر کو بتائیں۔
Keep your knees still. Only the ankles move. || گھٹنے نہ ہلائیں۔ صرف ٹخنے ہلیں۔
Leave a space under your chin and look up. Don’t pull your head. || ٹھوڑی کے نیچے جگہ رکھیں اور اوپر دیکھیں۔ سر نہ کھینچیں۔
Make the movement smaller and keep your stomach tight. || حرکت چھوٹی کریں اور پیٹ سخت رکھیں۔
No sound is recorded. Only your trainer, the managers and the administrator can see the video. Reception can’t. It is deleted after 30 days. || آواز ریکارڈ نہیں ہوتی۔ ویڈیو صرف آپ کا ٹرینر، مینیجر اور ایڈمنسٹریٹر دیکھ سکتے ہیں۔ ریسیپشن نہیں دیکھ سکتا۔ یہ 30 دن بعد حذف ہو جاتی ہے۔
Stand your phone up, about 3 steps away. || فون کو تقریباً 3 قدم دور کھڑا کریں۔
Your whole body should be in the picture, from the side or the front. || پورا جسم نظر آنا چاہیے، سائیڈ سے یا سامنے سے۔
Do 5 or 6 normal reps. || 5 یا 6 عام ریپ کریں۔
Record a set || سیٹ ریکارڈ کریں
Choose a video || ویڈیو چنیں
Start in 8 seconds || 8 سیکنڈ بعد شروع کریں
Turn the camera || کیمرہ بدلیں
Get into position || پوزیشن میں آ جائیں
Stop recording || ریکارڈنگ روکیں
Making it small enough to send… || بھیجنے کے لیے چھوٹا کیا جا رہا ہے…
Send to my trainer || اپنے ٹرینر کو بھیجیں
Record again || دوبارہ ریکارڈ کریں
Sent. Your trainer’s answer comes in Messages. || بھیج دیا گیا۔ ٹرینر کا جواب پیغامات میں آئے گا۔
The camera couldn’t be opened. Allow the camera for this app, or choose a video instead. || کیمرہ نہیں کھل سکا۔ ایپ کو کیمرے کی اجازت دیں، یا ویڈیو چنیں۔
This video can’t be opened. Record a set here instead. || یہ ویڈیو نہیں کھل سکی۔ یہاں سیٹ ریکارڈ کریں۔
The video couldn’t be sent. Check your internet and try again. || ویڈیو نہیں بھیجی جا سکی۔ انٹرنیٹ دیکھ کر دوبارہ کوشش کریں۔
This video is too big. Record a shorter one. || یہ ویڈیو بہت بڑی ہے۔ چھوٹی ویڈیو ریکارڈ کریں۔
All your extras are unlocked. || آپ کی تمام سہولتیں کھلی ہیں۔
1 day left || 1 دن باقی
{} days left || {} دن باقی
day left || دن باقی
Until {} || {} تک
{}, it’s all yours. || {}، یہ سب آپ کا ہے۔
Train || ورزش کریں
Eat well || اچھا کھائیں
Ask us || ہم سے پوچھیں
The clinic || کلینک
Reception || ریسیپشن
Add more months || مزید مہینے شامل کریں
Our launch gift to you: every extra, unlocked. || ہماری طرف سے افتتاحی تحفہ: ہر سہولت کھلی ہے۔
Follow your workout and diet plans, log them, and ask your trainer. || اپنے ورک آؤٹ اور غذائی پلان پر چلیں، ریکارڈ رکھیں اور ٹرینر سے پوچھیں۔
More from your membership, in one add-on. || آپ کی ممبرشپ کے ساتھ مزید سہولتیں، ایک ہی پیکج میں۔
This isn’t available on your account. Please ask at reception. || یہ آپ کے اکاؤنٹ پر دستیاب نہیں۔ ریسیپشن سے پوچھیں۔
✓ Request sent. Reception will confirm it. || ✓ درخواست بھیج دی گئی۔ ریسیپشن تصدیق کرے گی۔
Unlock {} || {} کھولیں
{} is part of {} || {} {} کا حصہ ہے
{} are part of {} || {} {} کا حصہ ہیں
{} is locked || {} بند ہے
You don’t have a diet plan yet. Ask your trainer for one. || ابھی آپ کا غذائی پلان نہیں۔ اپنے ٹرینر سے کہیں۔
Save {} || {} کی بچت
month || مہینہ
months || مہینے
{} month(s) || {} مہینے
1 month || 1 مہینہ
{} days || {} دن
Cash at desk || نقد
JazzCash || جیز کیش
Easypaisa || ایزی پیسہ
Bank || بینک
Cash || نقد
Card || کارڈ
Bank transfer || بینک ٹرانسفر
How long? || کتنے عرصے کے لیے؟
How will you pay? || ادائیگی کیسے کریں گے؟
Transaction ID || ٹرانزیکشن آئی ڈی
(optional) || (ضروری نہیں)
Payment screenshot || ادائیگی کا اسکرین شاٹ
Cancel || منسوخ
Loading the account… || اکاؤنٹ کھل رہا ہے…
the amount || رقم
Bank account || بینک اکاؤنٹ
Send {} to || {} اس اکاؤنٹ میں بھیجیں
Copy || کاپی
Copied || کاپی ہو گیا
This account is only for {}, not for your membership fee. Check the name before you send. || یہ اکاؤنٹ صرف {} کے لیے ہے، ممبرشپ فیس کے لیے نہیں۔ بھیجنے سے پہلے نام دیکھ لیں۔
Ask reception for the account number before you send money. || پیسے بھیجنے سے پہلے ریسیپشن سے اکاؤنٹ نمبر پوچھیں۔
Press and hold the number to copy it || کاپی کرنے کے لیے نمبر دبا کر رکھیں
Couldn't upload the screenshot: {} || اسکرین شاٹ اپ لوڈ نہیں ہو سکا: {}
Sent. Reception will confirm it. || بھیج دی گئی۔ ریسیپشن تصدیق کرے گی۔
✓ Request sent. We will confirm your payment. || ✓ درخواست بھیج دی گئی۔ ہم ادائیگی کی تصدیق کریں گے۔
Choose this || یہ چنیں
Other packages || دوسرے پیکج
another package || دوسرا پیکج
{}: part of {} || {}: {} کا حصہ
Your package has ended || آپ کا پیکج ختم ہو گیا ہے
Renew it to open this again. Everything you saved is still here. || اسے دوبارہ کھولنے کے لیے تجدید کریں۔ آپ کا محفوظ کیا ہوا سب کچھ موجود ہے۔
Choose a package to open this. || اسے کھولنے کے لیے پیکج چنیں۔
See this package || یہ پیکج دیکھیں
Your request is already sent. We will confirm your payment. || آپ کی درخواست پہلے ہی بھیجی جا چکی ہے۔ ہم ادائیگی کی تصدیق کریں گے۔
Renew or change package || پیکج کی تجدید یا تبدیلی
Choose a package || پیکج چنیں
Cash at the gym || جم میں نقد
Ask for the gym's account number before you send money: || پیسے بھیجنے سے پہلے جم کا اکاؤنٹ نمبر پوچھیں:
Ask the gym for its account number before you send money. || پیسے بھیجنے سے پہلے جم سے اس کا اکاؤنٹ نمبر پوچھیں۔
We will tell you the price by message before you pay. || ادائیگی سے پہلے ہم آپ کو پیغام میں قیمت بتائیں گے۔
Sent. We will confirm it soon. || بھیج دی گئی۔ ہم جلد تصدیق کریں گے۔
Pain medicine || درد کا علاج
Certified nutritionist || سرٹیفائیڈ ماہرِ غذائیت
Personal trainer || پرسنل ٹرینر
Nutrition || غذا
Training advice || ٹریننگ کا مشورہ
Pain or injury || درد یا چوٹ
Other || کچھ اور
Your consultation request is already with the clinic. They will contact you soon. || آپ کی درخواست کلینک کے پاس پہنچ چکی ہے۔ وہ جلد آپ سے رابطہ کریں گے۔
What is it about? || کس بارے میں؟
Tell the doctor briefly || ڈاکٹر کو مختصراً بتائیں
Best time to call || کال کا بہترین وقت
Send to the clinic || کلینک کو بھیجیں
e.g. Diet for fat loss, I train 4 days a week || مثلاً چربی کم کرنے کی غذا، ہفتے میں 4 دن ٹریننگ
e.g. after 6 pm || مثلاً شام 6 بجے کے بعد
Tell the doctor briefly what you'd like advice on || ڈاکٹر کو مختصراً بتائیں کہ کس بارے میں مشورہ چاہیے
Sent to Dr Rasheed Wellness Clinic. They will contact you. || Dr Rasheed Wellness Clinic کو بھیج دیا گیا۔ وہ آپ سے رابطہ کریں گے۔
✓ Request sent. The clinic will contact you. || ✓ درخواست بھیج دی گئی۔ کلینک آپ سے رابطہ کرے گا۔
Ask for a consultation || مشورے کی درخواست کریں
Renew membership || ممبرشپ کی تجدید
· with PT || · پرسنل ٹریننگ کے ساتھ
with PT || پرسنل ٹریننگ کے ساتھ
No plans listed. Please ask at reception. || کوئی پلان درج نہیں۔ ریسیپشن سے پوچھیں۔
Choose a plan || پلان چنیں
Ask reception for the gym's account number before you send money. || پیسے بھیجنے سے پہلے ریسیپشن سے جم کا اکاؤنٹ نمبر پوچھیں۔
e.g. I'll pay on Monday || مثلاً پیر کو ادائیگی ہو جائے گی
Sent. Reception will confirm your renewal. || بھیج دی گئی۔ ریسیپشن آپ کی تجدید کی تصدیق کرے گی۔
not signed in || سائن اِن نہیں ہیں
the file is over 6 MB || فائل 6 MB سے بڑی ہے
Ask for personal training || پرسنل ٹریننگ کی درخواست
Your goal || آپ کا مقصد
The trainer will contact you about timings and fees. || ٹرینر اوقات اور فیس کے لیے آپ سے رابطہ کرے گا۔
e.g. Lose 8 kg, back pain, build muscle, train 4 days a week || مثلاً 8 کلو وزن کم کرنا، کمر درد، مسلز بنانا، ہفتے میں 4 دن
Ask my trainer about this plan || اس پلان کے بارے میں ٹرینر سے پوچھیں
Tick off each meal and see your calories and protein add up || ہر کھانے پر نشان لگائیں اور کیلوریز اور پروٹین کا حساب دیکھیں
Log your weights and see your best lifts grow || اپنے وزن لکھیں اور اپنی بہترین کارکردگی بڑھتی دیکھیں
Ask your trainer about this plan by message || اس پلان کے بارے میں ٹرینر کو پیغام بھیجیں
diet plan || غذائی پلان
workout plan || ورک آؤٹ پلان
Get more from this {} || اس {} سے مزید فائدہ لیں
Gents reception || جینٹس ریسیپشن
Ladies reception || لیڈیز ریسیپشن
Gym reception || جم ریسیپشن
Gents || جینٹس
Ladies || لیڈیز
Gym || جم
Messages aren’t switched on yet. || پیغامات ابھی شروع نہیں ہوئے۔
You can message a trainer once you have personal training or a plan from the gym. || پرسنل ٹریننگ یا جم کا پلان ملنے کے بعد آپ ٹرینر کو پیغام بھیج سکتے ہیں۔
For chest pain, fainting or an emergency, don’t wait for a reply here. Get medical help. || سینے میں درد، بے ہوشی یا ایمرجنسی میں یہاں جواب کا انتظار نہ کریں۔ فوراً طبی مدد لیں۔
Message reception || ریسیپشن کو پیغام
Ask about your fee, the timings, a locker or anything else at the gym. || فیس، اوقات، لاکر یا جم کی کسی بھی بات کے بارے میں پوچھیں۔
Reception replies while the desk is open. || ریسیپشن کاؤنٹر کھلا ہونے پر جواب دیتی ہے۔
Reception replies while the desk is open. {} || ریسیپشن کاؤنٹر کھلا ہونے پر جواب دیتی ہے۔ {}
Only reception, the managers and the administrator can see this chat. || یہ چیٹ صرف ریسیپشن، مینیجرز اور ایڈمنسٹریٹر دیکھ سکتے ہیں۔
Trainers || ٹرینرز
Only you, your trainer, the managers and the administrator can open this chat, its photos, files and voice messages. || یہ چیٹ، اس کی تصویریں، فائلیں اور آواز کے پیغام صرف آپ، آپ کا ٹرینر، مینیجرز اور ایڈمنسٹریٹر کھول سکتے ہیں۔
Ask about an exercise, a meal swap or how your plan is going. || کسی ورزش، کھانے کی تبدیلی یا اپنے پلان کے بارے میں پوچھیں۔
Ask about your diet plan || اپنے غذائی پلان کے بارے میں پوچھیں
Ask about your workout plan || اپنے ورک آؤٹ پلان کے بارے میں پوچھیں
With {} || {} کے ساتھ
Ask about your workout or diet plan || اپنے ورک آؤٹ یا غذائی پلان کے بارے میں پوچھیں
Your trainer is preparing your plan. It appears here once our medical supervisor has approved it. || آپ کا ٹرینر پلان تیار کر رہا ہے۔ ہمارے میڈیکل سپروائزر کی منظوری کے بعد یہاں آ جائے گا۔
Workout and nutrition plans come with personal training. Your plan appears here once it is approved. || ورک آؤٹ اور غذائی پلان پرسنل ٹریننگ کے ساتھ ملتے ہیں۔ منظوری کے بعد آپ کا پلان یہاں آ جائے گا۔
Take care: || احتیاط:
Open today’s log || آج کا لاگ کھولیں
{} days a week || ہفتے میں {} دن
{} weeks || {} ہفتے
{} days a week, {} weeks || ہفتے میں {} دن، {} ہفتے
About this plan || اس پلان کے بارے میں
Approved by the medical supervisor || میڈیکل سپروائزر سے منظور شدہ
Approved by the medical supervisor on {} || میڈیکل سپروائزر نے {} کو منظور کیا
Approved by the medical supervisor, {} || میڈیکل سپروائزر سے منظور شدہ، {}
My diet plan || میرا غذائی پلان
See your meals in the Food tab || اپنے کھانے ”غذا“ میں دیکھیں
Nutrition plan · {} || غذائی پلان · {}
Weight, kg || وزن، کلو
Minutes || منٹ
Plate number || پلیٹ نمبر
Reps || ریپس
reps || ریپس
sets || سیٹ
Last time: {}. || پچھلی بار: {}
Write what you lift, then tick the set. It is saved in your log. || جتنا وزن اٹھائیں لکھیں، پھر سیٹ پر نشان لگائیں۔ یہ آپ کے لاگ میں محفوظ ہو جاتا ہے۔
No internet. Your sets are kept on this phone and saved when it is back. || انٹرنیٹ نہیں ہے۔ آپ کے سیٹ اس فون میں محفوظ ہیں، انٹرنیٹ آتے ہی لاگ میں آ جائیں گے۔
Back online. Your sets are saved. || انٹرنیٹ آ گیا۔ آپ کے سیٹ محفوظ ہو گئے۔
{}, to save this set in your log || {}، تاکہ یہ سیٹ لاگ میں محفوظ ہو
New best! {}: {} || نیا ریکارڈ! {}: {}
Start again || دوبارہ شروع کریں
Workout done. Well trained, {}! Log your weight in Progress if you weighed today. || ورزش مکمل۔ بہت خوب {}! آج وزن کیا ہے تو ”پیش رفت“ میں لکھ دیں۔
s rest || سیکنڈ آرام
Set {} of {} || سیٹ {}، کل {}
Tap a set when you finish it. The rest timer starts by itself. || سیٹ مکمل ہو تو اسے دبائیں۔ آرام کا ٹائمر خود چل پڑتا ہے۔
▶ How to do it || ▶ طریقہ دیکھیں
Exercise {} of {} || ورزش {}، کل {}
Current exercise || موجودہ ورزش
Sets of {} || {} کے سیٹ
Done || مکمل
{} of {} || {2} میں سے {1}
of {} sets || سیٹ مکمل، کل {}
Rest · {} || آرام · {}
Rest before {} || {} سے پہلے آرام
{} min || {} منٹ
Rest between exercises || ورزشوں کے درمیان آرام
Skip || چھوڑیں
+15s || +15 سیکنڈ
Go || چلیں
Go! || چلیں!
the next exercise || اگلی ورزش
Next: {} || اگلی: {}
Next: || اگلی:
English || انگریزی
Watch how to do it || طریقہ دیکھیں
▶ Watch how to do it || ▶ طریقہ دیکھیں
▶ Watch how to do it (اردو) || ▶ طریقہ دیکھیں (اردو)
Watch || دیکھیں
My plan || میرا پلان
At home || گھر پر
Exercises || ورزشیں
Log || لاگ
Bests || ریکارڈ
Loading videos… || ویڈیوز کھل رہی ہیں…
Exercise videos are coming soon. || ورزش کی ویڈیوز جلد آ رہی ہیں۔
No videos yet. Your trainers will add exercise videos here. || ابھی کوئی ویڈیو نہیں۔ ٹرینر یہاں ویڈیوز لگائیں گے۔
Video language || ویڈیو کی زبان
No Urdu videos here yet. || یہاں ابھی اردو ویڈیو نہیں۔
No English videos here yet. || یہاں ابھی انگریزی ویڈیو نہیں۔
No videos match. || ایسی کوئی ویڈیو نہیں ملی۔
Search videos, e.g. squat || ویڈیو تلاش کریں، مثلاً squat
Log your weight a few times to see your chart. || چارٹ دیکھنے کے لیے کچھ بار اپنا وزن لکھیں۔
kg || کلو
{} kg || {} کلو
{} kg since {} || {1} کلو، {2} سے
Tap a point to see that day. || کسی دن کا وزن دیکھنے کے لیے نقطہ دبائیں۔
Weight from {} to {} kg || وزن {} سے {} کلو
History || پچھلا ریکارڈ
Date || تاریخ
Weight || وزن
Waist || کمر
Log today || آج کا وزن
Weight (kg) || وزن (کلو)
Starts at your last weight. Tap − or + in half kilos, or type it. || آپ کے پچھلے وزن سے شروع ہوتا ہے۔ − یا + سے آدھا کلو بدلیں، یا خود لکھیں۔
More measurements (optional) || مزید پیمائش (ضروری نہیں)
Waist (cm) || کمر (سینٹی میٹر)
Chest (cm) || سینہ (سینٹی میٹر)
Arms (cm) || بازو (سینٹی میٹر)
Thighs (cm) || ران (سینٹی میٹر)
Body fat % || جسم کی چربی %
Save || محفوظ کریں
Your trainer can see these to adjust your plan. || آپ کا ٹرینر یہ دیکھ کر پلان بہتر کر سکتا ہے۔
Minus half a kilo || آدھا کلو کم
Weight in kilos || وزن کلو میں
Plus half a kilo || آدھا کلو زیادہ
on {} || {} کو
Enter your weight || اپنا وزن لکھیں
Saved || محفوظ ہو گیا
Saving… || محفوظ ہو رہا ہے…
No. {} › || نمبر {} ‹
No payments yet. || ابھی کوئی ادائیگی نہیں۔
Save / print || محفوظ / پرنٹ
Close || بند کریں
On iPhone: first tap || آئی فون پر پہلے دبائیں:
On iPhone, first tap || آئی فون پر پہلے دبائیں:
, then open the app from your Home Screen. || ، پھر ایپ ہوم اسکرین سے کھولیں۔
, then open the app from your Home Screen to turn notifications on. || ، پھر اطلاعات آن کرنے کے لیے ایپ ہوم اسکرین سے کھولیں۔
Turn on || آن کریں
Not now || ابھی نہیں
Turn on notifications || اطلاعات آن کریں
Get your trainer’s messages, a reminder 3 days before your plan ends, your receipts and new videos. || ٹرینر کے پیغام، پلان ختم ہونے سے 3 دن پہلے یاد دہانی، رسیدیں اور نئی ویڈیوز کی اطلاع پائیں۔
Your trainer’s messages, reminders before your plan ends, your receipts and new videos. || ٹرینر کے پیغام، پلان ختم ہونے سے پہلے یاد دہانی، رسیدیں اور نئی ویڈیوز۔
On iPhone, add the app to your Home Screen first (Share → Add to Home Screen). || آئی فون پر پہلے ایپ ہوم اسکرین پر لگائیں (Share → Add to Home Screen)۔
This phone’s browser can’t show notifications. Try Chrome. || اس فون کا براؤزر اطلاعات نہیں دکھا سکتا۔ کروم میں کھولیں۔
This browser can’t show notifications. Open the app in Chrome. || یہ براؤزر اطلاعات نہیں دکھا سکتا۔ ایپ کروم میں کھولیں۔
Notifications are blocked. Allow them in your phone’s settings for this app. || اطلاعات بند ہیں۔ فون کی سیٹنگز میں اس ایپ کے لیے اجازت دیں۔
Notifications are blocked on this phone. Allow them in your phone’s settings for this app. || اس فون پر اطلاعات بند ہیں۔ فون کی سیٹنگز میں اس ایپ کے لیے اجازت دیں۔
Notifications not turned on || اطلاعات آن نہیں ہوئیں
Notifications are on ✓ || اطلاعات آن ہیں ✓
Turning on… || آن ہو رہی ہیں…
Notifications are not ready at the gym yet. || جم میں اطلاعات ابھی تیار نہیں۔
Notifications, {} new || اطلاعات، {} نئی
now || ابھی
{} min ago || {} منٹ پہلے
{} h ago || {} گھنٹے پہلے
Couldn’t load your notifications. Check your internet and try again. || اطلاعات نہیں کھل سکیں۔ انٹرنیٹ دیکھیں اور دوبارہ کوشش کریں۔
● On for this phone || ● اس فون پر آن ہیں
Send a test || آزما کر دیکھیں
No notifications yet. || ابھی کوئی اطلاع نہیں۔
Test sent: it should appear in a few seconds || آزمائشی اطلاع بھیج دی گئی، چند سیکنڈ میں آ جائے گی
Your free trial ends tomorrow || آپ کا مفت ٹرائل کل ختم ہو رہا ہے
You logged {} set(s). See what you did, and keep going with {}. || آپ نے {} سیٹ لکھے۔ اپنی کارکردگی دیکھیں اور {} کے ساتھ جاری رکھیں۔
You can still log your lifts today and tomorrow. Write down your first set in Training. || آپ آج اور کل بھی لاگ لکھ سکتے ہیں۔ ”ٹریننگ“ میں اپنا پہلا سیٹ لکھیں۔
Open Food to see it. || دیکھنے کے لیے ”غذا“ کھولیں۔
Payment received: thank you! || ادائیگی مل گئی، شکریہ!
{} received · receipt No. {}. See it in Receipts. || {} موصول · رسید نمبر {}۔ ”رسیدیں“ میں دیکھیں۔
Thank you for your purchase || خریداری کا شکریہ
New video: {} || نئی ویڈیو: {}
Watch it in Training → Exercises. || ”ٹریننگ“ میں ”ورزشیں“ کھول کر دیکھیں۔
Your plan ends in 3 days || آپ کا پلان 3 دن میں ختم ہو رہا ہے
Your plan ends today || آپ کا پلان آج ختم ہو رہا ہے
Your plan has ended || آپ کا پلان ختم ہو گیا ہے
{} ends on {}. Renew in the app or at reception so there’s no break. || {} {} کو ختم ہو رہا ہے۔ وقفے سے بچنے کے لیے ایپ میں یا ریسیپشن پر تجدید کریں۔
Renew today to keep training without a break. || بغیر وقفے کے ٹریننگ جاری رکھنے کے لیے آج ہی تجدید کریں۔
Renew in the app or at reception. We’d love to see you back! || ایپ میں یا ریسیپشن پر تجدید کریں۔ ہمیں آپ کی واپسی کا انتظار ہے!
Your package ends in 3 days || آپ کا پیکج 3 دن میں ختم ہو رہا ہے
Your package ends today || آپ کا پیکج آج ختم ہو رہا ہے
Message from Gym Reception || جم ریسیپشن کا پیغام
Message from your trainer || آپ کے ٹرینر کا پیغام
Message from {} || پیغام: {}
Switch to dark mode || گہرا رنگ کریں
Switch to light mode || ہلکا رنگ کریں
Dark mode || گہرا رنگ
Light mode || ہلکا رنگ
Gym equipment || جم کا سامان
Supplements || سپلیمنٹس
Drinks || مشروبات
Clothing || کپڑے
Accessories || لوازمات
Available || دستیاب
Only a few left || صرف چند باقی
Sold out || ختم ہو گیا
Coming soon || جلد آ رہا ہے
{}% off || {}% رعایت
{} off || {} رعایت
Expected {} || متوقع: {}
Not on sale yet || ابھی فروخت شروع نہیں ہوئی
Offer ends {} || رعایت {} تک
On its way. You’ll be able to buy it at reception || جلد آ رہا ہے۔ ریسیپشن سے خرید سکیں گے
Pay and collect at reception || ریسیپشن پر ادائیگی کریں اور لے لیں
sold per {} || فی {} فروخت
Ask the gym on WhatsApp || واٹس ایپ پر جم سے پوچھیں
The shop isn’t open in the app yet. || ایپ میں دکان ابھی نہیں کھلی۔
Nothing for sale right now. || ابھی کچھ فروخت کے لیے نہیں۔
New stock is announced here. Ask at reception. || نیا سامان آنے پر یہاں بتایا جائے گا۔ ریسیپشن سے پوچھیں۔
{} item(s) in stock || {} چیزیں دستیاب
{} in stock || {} دستیاب
{} coming soon || {} جلد آ رہی ہیں
{} offer(s) on now || ابھی {} پر رعایت
Categories || اقسام
See it, try it and pay at reception. || ریسیپشن پر دیکھیں، آزمائیں اور ادائیگی کریں۔
Prices and stock can change. Reception has the final word. || قیمت اور دستیابی بدل سکتی ہے۔ حتمی بات ریسیپشن کی ہوگی۔
My account || میرا اکاؤنٹ
My membership || میری ممبرشپ
Last: {}, {} || آخری: {}، {}
No payments yet || ابھی کوئی ادائیگی نہیں
{} in the last 30 days || آخری 30 دن میں {}
My details and PIN || میری تفصیلات اور پِن
Extras || اضافی سہولتیں
Diet plan, trainer messages and more || غذائی پلان، ٹرینر سے پیغامات اور مزید
Everything it includes || اس میں کیا کیا شامل ہے
The gym shop: gear, supplements, drinks || جم کی دکان: سامان، سپلیمنٹس، مشروبات
Nutrition, training and pain advice || غذا، ٹریننگ اور درد کا مشورہ
Message your trainer with {} || {} کے ساتھ ٹرینر کو پیغام بھیجیں
Message reception with {} || {} کے ساتھ ریسیپشن کو پیغام بھیجیں
Ask about your package or payment || اپنے پیکج یا ادائیگی کے بارے میں پوچھیں
Personal training || پرسنل ٹریننگ
Ask for a trainer || ٹرینر کی درخواست کریں
Visit our website || ہماری ویب سائٹ دیکھیں
Services, directions, feedback and more || سہولتیں، راستہ، رائے اور مزید
WhatsApp community || واٹس ایپ کمیونٹی
Feedback or complaint || رائے یا شکایت
How to use the app || ایپ کیسے استعمال کریں
Sign out || سائن آؤٹ
Loading… || کھل رہا ہے…
No check-ins recorded yet. || ابھی کوئی حاضری درج نہیں۔
Recent visits || حالیہ حاضری
{} visits in the last 30 days || آخری 30 دن میں {} حاضریاں
visits in the last 30 days || حاضریاں، آخری 30 دن میں
Complaint || شکایت
Idea || تجویز
Send || بھیجیں
Rating || درجہ
Tell us what's good or what we should fix || بتائیں کیا اچھا ہے اور کیا بہتر ہونا چاہیے
Today: {} || آج: {}
Call the gym || جم کو کال کریں
Timings & directions || اوقات اور راستہ
Client no. || کلائنٹ نمبر
Member no. || ممبر نمبر
With us since || ہمارے ساتھ
Member since || ممبر بنے
Mobile || موبائل
Section || سیکشن
Plan || پلان
Details wrong? Ask at reception. || کوئی تفصیل غلط ہے؟ ریسیپشن سے پوچھیں۔
How your information is used || آپ کی معلومات کا استعمال
Change PIN || پِن بدلیں
Back to {} || واپس: {}
Your request is already sent. The trainer will contact you. || آپ کی درخواست پہلے ہی بھیجی جا چکی ہے۔ ٹرینر آپ سے رابطہ کرے گا۔
Write a short message || مختصر پیغام لکھیں
Thank you! The management will read it. || شکریہ! انتظامیہ اسے پڑھے گی۔
New 6-digit PIN || نیا 6 ہندسوں کا پِن
Type it again || دوبارہ لکھیں
The PIN must be 6 digits || پِن 6 ہندسوں کا ہونا چاہیے
Choose a less obvious PIN || ذرا مشکل پِن چنیں
The two PINs are different || دونوں پِن مختلف ہیں
Please sign out and in again, then change your PIN. || سائن آؤٹ کر کے دوبارہ سائن اِن کریں، پھر پِن بدلیں۔
PIN changed || پِن بدل گیا
days left || دن باقی
See your days left || اپنے باقی دن دیکھیں
Your package is on Home. Renew it there before the days run out. || آپ کا پیکج ”ہوم“ پر ہے۔ دن ختم ہونے سے پہلے وہیں تجدید کریں۔
Your membership card is on Home. Tap it to show your QR code at reception. || آپ کا ممبرشپ کارڈ ”ہوم“ پر ہے۔ ریسیپشن پر QR کوڈ دکھانے کے لیے اسے دبائیں۔
Log your workout || اپنی ورزش لکھیں
Open Training and tap each set as you finish it. The rest timer starts by itself. || ”ٹریننگ“ کھولیں اور ہر سیٹ مکمل ہونے پر اسے دبائیں۔ آرام کا ٹائمر خود چل پڑتا ہے۔
Open Training, then Log. Write your weight and tick each set. The rest timer starts by itself. || ”ٹریننگ“ میں ”لاگ“ کھولیں۔ وزن لکھیں اور ہر سیٹ پر نشان لگائیں۔ آرام کا ٹائمر خود چل پڑتا ہے۔
Log your lifts free for 7 days || 7 دن مفت ورک آؤٹ لاگ
Start it on Home or in Training, then Log. No payment now, and it stops by itself. || ”ہوم“ سے یا ”ٹریننگ“ کے ”لاگ“ سے شروع کریں۔ ابھی کوئی ادائیگی نہیں، اور یہ خود بند ہو جاتا ہے۔
Learn each exercise || ہر ورزش سیکھیں
Open Training, then Exercises. See which muscle each one trains and the key points. || ”ٹریننگ“ میں ”ورزشیں“ کھولیں۔ دیکھیں کون سی ورزش کس مسل کے لیے ہے اور اہم باتیں کیا ہیں۔
Ask the doctor || ڈاکٹر سے پوچھیں
Nutrition, training or pain advice from Dr Rasheed Wellness Clinic. Tap Ask the clinic. || Dr Rasheed Wellness Clinic سے غذا، ٹریننگ یا درد کا مشورہ۔ ”کلینک سے پوچھیں“ دبائیں۔
Watch your weight change || اپنا وزن بدلتا دیکھیں
Open Progress and write your weight once a week. The chart shows how far you have come. || ”پیش رفت“ کھولیں اور ہفتے میں ایک بار وزن لکھیں۔ چارٹ بتاتا ہے کہ کتنا فرق آیا۔
Track what you eat || اپنے کھانے کا حساب رکھیں
Open Food and add your meals from a list of Pakistani foods. || ”غذا“ کھولیں اور پاکستانی کھانوں کی فہرست سے اپنے کھانے شامل کریں۔
Next || آگے
Chest || سینہ
Back || کمر
Shoulders || کندھے
Arms || بازو
Legs || ٹانگیں
Glutes || کولہے
Core || پیٹ اور کور
Full body || پورا جسم
Cardio || کارڈیو
chest || سینہ
back || کمر
shoulders || کندھے
legs || ٹانگیں
arms || بازو
glutes || کولہے
Machine || مشین
Machines || مشینیں
Dumbbell || ڈمبل
Dumbbells || ڈمبل
dumbbells || ڈمبل
Barbell || باربل
Cable || کیبل
Bodyweight || جسمانی وزن
Plate || پلیٹ
Kg || کلو
Machine: write the plate (pin) number || مشین: پلیٹ (پِن) کا نمبر لکھیں
Bodyweight: reps only || جسمانی وزن: صرف ریپس
Weight in kilos, both sides added together || وزن کلو میں، دونوں طرف کا ملا کر
{} reps || {} ریپس
Plate {} || پلیٹ {}
Plate {} × {} || پلیٹ {1}، {2} ریپس
{} kg × {} || {1} کلو، {2} ریپس
{} exercise(s) from your plan added || آپ کے پلان کی {} ورزشیں شامل ہو گئیں
None of your plan’s exercises are in the list yet || آپ کے پلان کی ورزشیں ابھی فہرست میں نہیں
The exercise library is coming soon. || ورزشوں کی فہرست جلد آ رہی ہے۔
Loading exercises… || ورزشیں کھل رہی ہیں…
With video || ویڈیو کے ساتھ
With a video || ویڈیو کے ساتھ
All videos || سب ویڈیوز
Video || ویڈیو
No exercises match. || ایسی کوئی ورزش نہیں ملی۔
Search exercises, e.g. press || ورزش تلاش کریں، مثلاً press
The video is part of Giants Plus. || یہ ویڈیو Giants Plus کا حصہ ہے۔
Key points || اہم باتیں
Ask a trainer on the floor to show you this one. || یہ ورزش جم میں ٹرینر سے سیکھ لیں۔
Last time · {} || پچھلی بار · {}
Last time {} || پچھلی بار {}
Your best || آپ کا ریکارڈ
Log it with {} || {} کے ساتھ لکھیں
Open in today’s log || آج کے لاگ میں کھولیں
Add to today’s log || آج کے لاگ میں شامل کریں
Today || آج
Yesterday || گزشتہ کل
Tomorrow || آنے والا کل
The workout log is coming soon. || ورک آؤٹ لاگ جلد آ رہا ہے۔
Loading your log… || آپ کا لاگ کھل رہا ہے…
Start with your plan, or add exercises one by one. || اپنے پلان سے شروع کریں، یا ایک ایک کر کے ورزش شامل کریں۔
Add the exercises you do. Next time, your numbers fill in by themselves. || جو ورزشیں کرتے ہیں شامل کریں۔ اگلی بار نمبر خود بھر جائیں گے۔
Nothing logged yet today || آج ابھی کچھ نہیں لکھا
Nothing logged on this day || اس دن کچھ نہیں لکھا
Start my plan · {} || میرا پلان شروع کریں · {}
Add exercise || ورزش شامل کریں
Tick a set when you finish it. It saves straight away and the rest timer starts. || سیٹ مکمل ہو تو نشان لگائیں۔ فوراً محفوظ ہو جاتا ہے اور آرام کا ٹائمر چل پڑتا ہے۔
Day before || پچھلا دن
Next day || اگلا دن
Last: {} || پچھلی بار: {}
Best {} || ریکارڈ {}
Remove last set || آخری سیٹ ہٹائیں
New best! || نیا ریکارڈ!
was {} || پہلے {}
Set || سیٹ
+ Add set || + سیٹ شامل کریں
Remove {} from this day || اس دن سے {} ہٹائیں
Write the minutes first || پہلے منٹ لکھیں
Write the plate number (1 to 40) || پلیٹ نمبر لکھیں (1 سے 40)
Write the weight in kilos || وزن کلو میں لکھیں
Write the reps || ریپس لکھیں
in your plan || آپ کے پلان میں
Add an exercise || ورزش شامل کریں
Recent || حالیہ
Search, e.g. curl || تلاش کریں، مثلاً curl
No exercise by that name. Ask a trainer to add it. || اس نام کی کوئی ورزش نہیں۔ ٹرینر سے شامل کروائیں۔
Best lifts are coming soon. || ریکارڈ جلد آ رہے ہیں۔
No lifts yet || ابھی کوئی ریکارڈ نہیں
Log your sets and your best lifts show up here, with how they grow. || اپنے سیٹ لکھیں، آپ کے ریکارڈ اور ان کی بہتری یہاں نظر آئے گی۔
Best {} · {} || ریکارڈ {} · {}
Last {} || آخری {}
workouts this month || ورزشیں، اس مہینے
sets in 7 days || سیٹ، 7 دن میں
exercises || ورزشیں
Best {} on {} || ریکارڈ {}، {} کو
{} session(s) || {} بار
About this exercise || اس ورزش کے بارے میں
Workout logged. Well trained! || ورزش محفوظ ہو گئی۔ بہت خوب!
The food diary isn’t switched on yet. Ask the gym. || فوڈ ڈائری ابھی شروع نہیں ہوئی۔ جم سے پوچھیں۔
Your diet plan is ready || آپ کا غذائی پلان تیار ہے
Your trainer has made you a diet plan. Open it with {}, tick off each meal and ask your trainer about it. || آپ کے ٹرینر نے آپ کے لیے غذائی پلان بنایا ہے۔ {} کے ساتھ کھولیں، ہر کھانے پر نشان لگائیں اور ٹرینر سے پوچھیں۔
Diet plan language || غذائی پلان کی زبان
{} added to your food diary || {} آپ کی فوڈ ڈائری میں شامل ہو گیا
Follow a diet plan made by your trainer and approved by our medical supervisor || ٹرینر کے بنائے اور ہمارے میڈیکل سپروائزر کے منظور کردہ غذائی پلان پر چلیں
Ask your trainer about your plan by message || اپنے پلان کے بارے میں ٹرینر کو پیغام بھیجیں
What you get || آپ کو کیا ملے گا
Log breakfast, lunch, dinner and snacks from a list of Pakistani foods || پاکستانی کھانوں کی فہرست سے ناشتہ، دوپہر اور رات کا کھانا اور ہلکی غذا لکھیں
See calories, protein, carbs and fat against your daily goal || کیلوریز، پروٹین، کاربز اور چکنائی اپنے روزانہ ہدف کے ساتھ دیکھیں
Track water and see your week || پانی کا حساب رکھیں اور اپنا ہفتہ دیکھیں
kcal over || کیلوریز زیادہ
kcal remaining || کیلوریز باقی
kcal eaten || کیلوریز کھائیں
kcal || کیلوریز
{} kcal || {} کیلوریز
Protein || پروٹین
Carbs || کاربز
Fat || چکنائی
Goals set by {} || ہدف مقرر کیا: {}
Goal || ہدف
Left || باقی
Eaten || کھایا
Calories remaining || باقی کیلوریز
Set your daily goal to see what’s left for the day. || دن میں کتنا باقی ہے، یہ دیکھنے کے لیے روزانہ کا ہدف مقرر کریں۔
Set my daily goal || میرا روزانہ ہدف مقرر کریں
Copy from yesterday || کل والا کاپی کریں
Copy yesterday's {} || کل کا {} کاپی کریں
Add food to {} || {} میں کھانا شامل کریں
{} glass(es) || {} گلاس
{} glass || {} گلاس
Water || پانی
{} / {} glasses || {} گلاس، ہدف {}
Nutrients || غذائی اجزا
My week || میرا ہفتہ
Goals || ہدف
Calories are for typical home and restaurant portions: a good guide, not exact. || کیلوریز گھر اور ریستوران کے عام حصوں کے مطابق ہیں: اچھا اندازہ، بالکل درست نہیں۔
Day || دن
Previous day || پچھلا دن
Choose a day || دن چنیں
Meals || کھانے
My food || میرا کھانا
Gym list || جم کی فہرست
Add to {} || {} میں شامل کریں
All foods || سب کھانے
My foods || میرے کھانے
Quick add calories || کیلوریز فوری شامل کریں
Create a food || نیا کھانا بنائیں
Search: roti, biryani, chai, اردو… || تلاش: روٹی، بریانی، چائے…
Search foods || کھانا تلاش کریں
No food called “{}”. || ”{}“ نام کا کھانا نہیں ملا۔
Create it || نیا بنائیں
Foods you log will show here. || جو کھانے لکھیں گے یہاں آئیں گے۔
Foods you create (like ammi’s paratha) show here. || آپ کے بنائے ہوئے کھانے (جیسے امی کا پراٹھا) یہاں آئیں گے۔
Nothing here. || یہاں کچھ نہیں۔
Fibre || فائبر
Sugar || چینی
Sodium || سوڈیم
Servings || حصے
Grams || گرام
Remove || ہٹائیں
Meal || کھانا
Less || کم
Amount || مقدار
Add || شامل کریں
Removed || ہٹا دیا گیا
Removed {} || {} ہٹا دیا گیا
Enter how much you had. || کتنا کھایا، لکھیں۔
The food diary is part of {}. || فوڈ ڈائری {} کا حصہ ہے۔
Added to {} || {} میں شامل ہو گیا
Quick add || فوری اضافہ
What was it? || کیا کھایا؟
Calories (kcal) || کیلوریز
Protein (g) || پروٹین (گرام)
Carbs (g) || کاربز (گرام)
Fat (g) || چکنائی (گرام)
e.g. Wedding dinner || مثلاً شادی کا کھانا
Enter the calories. || کیلوریز لکھیں۔
Added || شامل ہو گیا
For something not in the list, e.g. a homemade dish. Check the label on packed food. Only you can see it. || جو فہرست میں نہ ہو، مثلاً گھر کا بنا کھانا۔ پیکٹ والی چیز کا لیبل دیکھ لیں۔ یہ صرف آپ کو نظر آتا ہے۔
Name || نام
One serving is || ایک حصہ کتنا ہے
Weight of a serving (g) || ایک حصے کا وزن (گرام)
In one serving || ایک حصے میں
Fibre, sugar, sodium (optional) || فائبر، چینی، سوڈیم (ضروری نہیں)
Fibre (g) || فائبر (گرام)
Sugar (g) || چینی (گرام)
Sodium (mg) || سوڈیم (ملی گرام)
Save & add || محفوظ کریں اور شامل کریں
e.g. Ammi’s aloo paratha || مثلاً امی کا آلو پراٹھا
e.g. 1 plate, 1 piece || مثلاً 1 پلیٹ، 1 ٹکڑا
Give it a name. || کوئی نام لکھیں۔
Enter the calories in one serving. || ایک حصے کی کیلوریز لکھیں۔
Nothing logged for {} yesterday || کل {} میں کچھ نہیں لکھا تھا
Copied {} item(s) || {} چیزیں کاپی ہو گئیں
My daily goals || میرے روزانہ کے ہدف
Your goals were set by {}. Change them only if they agree. || آپ کے ہدف {} نے مقرر کیے ہیں۔ ان کے مشورے سے ہی بدلیں۔
Save goals || ہدف محفوظ کریں
Goals saved || ہدف محفوظ ہو گئے
Nutrients · {} || غذائی اجزا · {}
Calories from protein {}% · carbs {}% · fat {}%. || کیلوریز: پروٹین {}%، کاربز {}%، چکنائی {}%۔
Nutrient || جزو
Fibre, sugar and sodium use general guides for adults. || فائبر، چینی اور سوڈیم بالغوں کی عام ہدایات کے مطابق ہیں۔
days near your goal || دن ہدف کے قریب
Log your meals for a few days to see your week. || اپنا ہفتہ دیکھنے کے لیے کچھ دن کھانے لکھیں۔
/7 days logged || دن لکھے، 7 میں سے
avg kcal || اوسط کیلوریز
avg protein || اوسط پروٹین
glasses of water || گلاس پانی
No equipment || بغیر سامان
no equipment || بغیر سامان
Resistance bands || ورزشی بینڈ
resistance bands || ورزشی بینڈ
, change sides halfway || ، آدھے وقت پر طرف بدلیں
each side || ہر طرف
Round {} of {} || راؤنڈ {}، کل {}
Stretch || اسٹریچ
Warm-up || وارم اپ
Warm up || وارم اپ
Home workouts are coming soon. || گھر کی ورزشیں جلد آ رہی ہیں۔
Loading home workouts… || گھر کی ورزشیں کھل رہی ہیں…
Our medical supervisor is checking the home programs. They appear here once approved. || ہمارے میڈیکل سپروائزر گھر کے پروگرام چیک کر رہے ہیں۔ منظوری کے بعد یہاں آ جائیں گے۔
Free || مفت
Free to start now || ابھی مفت شروع کریں
More programs || مزید پروگرام
{} done || {} مکمل
{} days a week, {} || ہفتے میں {} دن، {}
{} home workout(s) in the last 7 days. || آخری 7 دن میں گھر پر {} ورزشیں۔
For everyone || سب کے لیے
Ladies programs || لیڈیز پروگرام
Made for training at home, with no jumping. || گھر پر ورزش کے لیے، بغیر اچھل کود کے۔
Train without machines. The app times each exercise and tells you what comes next. || مشین کے بغیر ورزش کریں۔ ایپ ہر ورزش کا وقت رکھتی ہے اور بتاتی ہے کہ آگے کیا ہے۔
All levels || ہر سطح
Beginner || ابتدائی
Intermediate || درمیانی
Easier || آسان
Normal || نارمل
Harder || مشکل
No jumping || بغیر اچھل کود
Quieter, and easier on the knees || خاموش، اور گھٹنوں کے لیے آسان
{} exercises, about {} min || {} ورزشیں، تقریباً {} منٹ
How hard? || کتنی مشکل؟
Leave a day between hard workouts. Do the days in order, then start again. || مشکل ورزشوں کے درمیان ایک دن چھوڑیں۔ دن ترتیب سے کریں، پھر دوبارہ شروع کریں۔
Renew my package || میرے پیکج کی تجدید
Home programs || گھر کے پروگرام
Easier: || آسان:
Harder: || مشکل:
{} rounds || {} راؤنڈ
How long do you have? || آپ کے پاس کتنا وقت ہے؟
Starts with a short warm-up and ends with stretches. Tap an exercise to see how to do it. || مختصر وارم اپ سے شروع اور اسٹریچ پر ختم۔ طریقہ دیکھنے کے لیے ورزش دبائیں۔
Before you start || شروع کرنے سے پہلے
Pregnant, or gave birth in the last 3 months? Ask your doctor before you start. || حاملہ ہیں، یا پچھلے 3 مہینوں میں بچے کی پیدائش ہوئی ہے؟ شروع کرنے سے پہلے اپنے ڈاکٹر سے پوچھیں۔
Your health form mentions a health problem, injury or medicine. || آپ کے ہیلتھ فارم میں کسی بیماری، چوٹ یا دوا کا ذکر ہے۔
Ask your trainer or your doctor before your first home workout. || گھر کی پہلی ورزش سے پہلے اپنے ٹرینر یا ڈاکٹر سے پوچھیں۔
I have asked, and I was told I can do this || میں نے پوچھ لیا ہے، اور مجھے اجازت مل گئی ہے
Send a message || پیغام بھیجیں
Clear some floor space. Use a chair or table that cannot slide. || فرش پر جگہ خالی کریں۔ ایسی کرسی یا میز لیں جو پھسلے نہیں۔
Stop straight away if you feel chest pain, dizziness, trouble breathing or sharp pain, || سینے میں درد، چکر، سانس میں دشواری یا تیز درد ہو تو فوراً رک جائیں،
and get medical help if it does not settle quickly. || اور جلد آرام نہ آئے تو طبی مدد لیں۔
Keep breathing. Never hold your breath. || سانس لیتے رہیں۔ سانس کبھی نہ روکیں۔
Start workout || ورزش شروع کریں
Home workout || گھر کی ورزش
Sound off || آواز بند
Sound on || آواز آن
Get ready || تیار ہو جائیں
Rest || آرام
Change sides halfway || آدھے وقت پر طرف بدلیں
Start now || ابھی شروع کریں
Pause || روکیں
Resume || جاری رکھیں
Then: {} || پھر: {}
Stop workout || ورزش ختم کریں
Change sides now || اب طرف بدلیں
Stop and save {} minutes || ختم کریں اور {} منٹ محفوظ کریں
Stop the workout? || ورزش ختم کریں؟
Keep going || جاری رکھیں
Stop without saving || محفوظ کیے بغیر ختم کریں
That was a quick look || یہ صرف ایک جھلک تھی
Workouts under 3 minutes are not saved. || 3 منٹ سے کم ورزش محفوظ نہیں ہوتی۔
Workout done || ورزش مکمل
Good effort || اچھی کوشش
Too easy || بہت آسان
Just right || بالکل ٹھیک
Too hard || بہت مشکل
{}, {} min || {}، {} منٹ
How did it feel? || کیسی لگی؟
Save without answering || جواب دیے بغیر محفوظ کریں
Couldn’t save: {} || محفوظ نہیں ہو سکا: {}
Leave without saving || محفوظ کیے بغیر بند کریں
Saved. Well done! || محفوظ ہو گیا۔ شاباش!
Saved. Well done! Try Harder next time, or add a round. || محفوظ ہو گیا۔ شاباش! اگلی بار ”مشکل“ چنیں یا ایک راؤنڈ بڑھائیں۔
Saved. Well done! Try Easier next time, or one round less. || محفوظ ہو گیا۔ شاباش! اگلی بار ”آسان“ چنیں یا ایک راؤنڈ کم کریں۔
Back to the workout || ورزش پر واپس
Ladies programs at home || گھر پر لیڈیز پروگرام
Train at home || گھر پر ورزش
No machines. The app times every exercise. || مشین کی ضرورت نہیں۔ ایپ ہر ورزش کا وقت رکھتی ہے۔
Start at home || گھر سے آغاز
New to exercise, or back after a break. Simple moves with a chair and a wall. || ورزش میں نئے ہیں یا وقفے کے بعد واپسی؟ کرسی اور دیوار کے ساتھ آسان ورزشیں۔
15-minute workout || 15 منٹ کی ورزش
Short on time? Two full-body workouts you can fit in anywhere. || وقت کم ہے؟ پورے جسم کی دو ورزشیں جو کہیں بھی ہو جائیں۔
Fat loss at home || گھر پر چربی میں کمی
Keeps you moving and builds muscle at the same time. Works best with your diet plan. || مسلسل حرکت اور ساتھ ہی مسلز۔ غذائی پلان کے ساتھ بہترین نتیجہ۔
Strong without equipment || بغیر سامان کے مضبوط
Harder bodyweight work for people who already train. || پہلے سے ورزش کرنے والوں کے لیے مشکل ورزشیں، صرف جسم کے وزن سے۔
Dumbbells at home || گھر پر ڈمبل
One pair of dumbbells, whole body, three days a week. || ڈمبل کی ایک جوڑی، پورا جسم، ہفتے میں تین دن۔
Bands at home || گھر پر بینڈ
Light, easy to travel with, and kind to the joints. || ہلکے، سفر میں آسان، اور جوڑوں کے لیے نرم۔
Back and posture || کمر اور جسم کی ساخت
Gentle strength for people who sit for long hours. Not a treatment for back pain. || دیر تک بیٹھنے والوں کے لیے ہلکی ورزش۔ یہ کمر درد کا علاج نہیں۔
Strong start || مضبوط آغاز
Your first four weeks. Clear steps, no jumping, no equipment. || آپ کے پہلے چار ہفتے۔ واضح طریقہ، نہ اچھل کود، نہ سامان۔
Lower body and core || نچلا جسم اور کور
Glutes, thighs and a stronger middle, three days a week. || کولہے، رانیں اور مضبوط کور، ہفتے میں تین دن۔
Fat loss, no jumping || چربی میں کمی، بغیر اچھل کود
Raises your heart rate without disturbing the neighbours downstairs. || دل کی دھڑکن بڑھائے، نیچے والوں کو تنگ کیے بغیر۔
Arms, shoulders and posture || بازو، کندھے اور جسم کی ساخت
Light dumbbells or two water bottles. Firm arms and an upright back. || ہلکے ڈمبل یا پانی کی دو بوتلیں۔ مضبوط بازو اور سیدھی کمر۔
15-minute express || 15 منٹ ایکسپریس
For busy days. No equipment and no jumping. || مصروف دنوں کے لیے۔ نہ سامان، نہ اچھل کود۔
Full body {} || پورا جسم {}
Legs and heart || ٹانگیں اور دل
Upper body and core || اوپری جسم اور کور
Whole body || پورا جسم
Pull and core || پُل اور کور
Core and hips || کور اور کولہے
Upper back || اوپری کمر
Hips and core || کولہے اور کور
Steady burn {} || مسلسل ورزش {}
Arms and shoulders || بازو اور کندھے
Express {} || ایکسپریس {}
Your health details and food diary are seen only by your trainer and the gym’s management, not by reception. || آپ کی صحت کی تفصیلات اور فوڈ ڈائری صرف آپ کا ٹرینر اور جم کی انتظامیہ دیکھتی ہے، ریسیپشن نہیں۔
Ask about your plan or a pain || اپنے پلان یا کسی درد کے بارے میں پوچھیں
Get stronger and see the proof || طاقت بڑھائیں اور ثبوت دیکھیں
Your workouts, meals and trainer in one app || آپ کی ورزش، کھانے اور ٹرینر ایک ہی ایپ میں
My best lifts || میرے ریکارڈ
Started at {} || آغاز {}
Pull day || پُل کا دن
Leg day || ٹانگوں کا دن
Well done! Add {} kg next time. || شاباش! اگلی بار {} کلو بڑھائیں۔
Lunch eaten || دوپہر کا کھانا کھا لیا
Protein {} g || پروٹین {} گرام
See what’s inside || دیکھیں اندر کیا ہے
Open my log || میرا لاگ کھولیں
about {} a day || روزانہ تقریباً {}
Open my plan || میرا پلان کھولیں
Start my plan || میرا پلان شروع کریں
Try a free 15-minute workout || 15 منٹ کی مفت ورزش آزمائیں
Plans checked || پلان کی جانچ
Injuries considered || چوٹ کا خیال
A doctor behind your training || آپ کی ٹریننگ کے پیچھے ایک ڈاکٹر
Watch your lifts go up || اپنے وزن بڑھتے دیکھیں
Log your sets in the gym. The app keeps your best and tells you when you beat it. || جم میں اپنے سیٹ لکھیں۔ ایپ آپ کا ریکارڈ رکھتی ہے اور ٹوٹنے پر بتاتی ہے۔
Hit your protein every day || روزانہ پروٹین پورا کریں
Log your food, desi meals included, and see your protein and calories add up. || دیسی کھانوں سمیت اپنا کھانا لکھیں اور پروٹین اور کیلوریز کا حساب دیکھیں۔
Calories || کیلوریز
See exercises done right || ورزش کا درست طریقہ دیکھیں
Clear videos with the setup, the tempo and the common mistakes. || واضح ویڈیوز: تیاری، رفتار اور عام غلطیاں۔
Know what to eat today || جانیں آج کیا کھانا ہے
Keep a simple food diary || آسان فوڈ ڈائری رکھیں
A diet plan made for you. Tick each meal as you eat it. || آپ کے لیے بنا غذائی پلان۔ کھاتے جائیں اور نشان لگائیں۔
Write down your meals and see your calories and protein. || اپنے کھانے لکھیں اور کیلوریز اور پروٹین دیکھیں۔
Breakfast || ناشتہ
Lunch || دوپہر کا کھانا
Dinner || رات کا کھانا
Snack || ہلکی غذا
Snacks || ہلکی غذا
Evening snack || شام کی ہلکی غذا
Sehri || سحری
Iftar || افطار
Before training || ورزش سے پہلے
After training || ورزش کے بعد
Before bed || سونے سے پہلے
Train at home, guided || گھر پر ورزش، رہنمائی کے ساتھ
The app times every exercise. No machines needed. || ایپ ہر ورزش کا وقت رکھتی ہے۔ مشین کی ضرورت نہیں۔
Ask your trainer any time || ٹرینر سے جب چاہیں پوچھیں
Write from home and get the answer in the app. || گھر سے لکھیں اور جواب ایپ میں پائیں۔
My back feels tight after deadlifts. What should I do? || ڈیڈ لفٹ کے بعد کمر میں کھنچاؤ ہے۔ کیا کرنا چاہیے؟
My knee hurts a little in squats. What should I do? || اسکواٹ میں گھٹنے میں ہلکا درد ہوتا ہے۔ کیا کرنا چاہیے؟
Rest it, and see me before your next set. || آرام دیں، اور اگلے سیٹ سے پہلے مجھ سے ملیں۔
Use the chair squat this week, and go only halfway down. || اس ہفتے چیئر اسکواٹ کریں، اور صرف آدھا نیچے جائیں۔
The numbers, meals and messages here are examples. || یہاں دیے گئے نمبر، کھانے اور پیغام صرف مثال ہیں۔
The meals and messages here are examples. || یہاں دیے گئے کھانے اور پیغام صرف مثال ہیں۔
Look inside || اندر دیکھیں
You also get || یہ بھی ملتا ہے
one payment || ایک ادائیگی
Choose your plan || اپنا پلان چنیں
Start training || ٹریننگ شروع کریں
See programs || پروگرام دیکھیں
No machines needed || مشین کی ضرورت نہیں
The app times every exercise || ایپ ہر ورزش کا وقت رکھتی ہے
{} day(s) left || {} دن باقی
Last day || آخری دن
{}, was {} || {}، پہلے {}
A plan made for you || آپ کے لیے بنا ہوا پلان
Your trainer writes it. A doctor from our clinic checks it before you get it. || آپ کا ٹرینر لکھتا ہے۔ ہمارے کلینک کا ڈاکٹر آپ کو ملنے سے پہلے چیک کرتا ہے۔
Build muscle || مسلز بنائیں
Push || پُش
Pull || پُل
Upper || اوپری جسم
Lower || نچلا جسم
Take care: stiff shoulder. Pull the bar to your chest, never behind the neck. || احتیاط: کندھے میں اکڑاؤ۔ بار سینے کی طرف کھینچیں، گردن کے پیچھے کبھی نہیں۔
Strong and toned || مضبوط اور متناسب
Take care: knee pain. Use the chair squat first. || احتیاط: گھٹنے میں درد۔ پہلے چیئر اسکواٹ کریں۔
Write down every set || ہر سیٹ لکھیں
Next time, your last weights are already filled in. The rest timer starts by itself. || اگلی بار آپ کے پچھلے وزن پہلے سے بھرے ہوں گے۔ آرام کا ٹائمر خود چل پڑتا ہے۔
See your lifts go up || اپنے وزن بڑھتے دیکھیں
Your best for every exercise, and how far you have come. || ہر ورزش میں آپ کا ریکارڈ، اور اب تک کی بہتری۔
My bests || میرے ریکارڈ
new bests || نئے ریکارڈ
new best || نیا ریکارڈ
workouts || ورزشیں
A diet plan made for you with food from your own kitchen, checked by a doctor. || آپ کے اپنے کچن کے کھانوں سے بنا غذائی پلان، ڈاکٹر سے چیک شدہ۔
{} calories a day || روزانہ {} کیلوریز
{} g protein, to build muscle || {} گرام پروٹین، مسلز کے لیے
{} g protein, balanced meals || {} گرام پروٹین، متوازن کھانے
Chicken salan, 2 roti, salad || چکن سالن، 2 روٹی، سلاد
Banana milkshake, nuts || کیلے کا ملک شیک، خشک میوے
Grilled chicken, daal, rice || گرلڈ چکن، دال، چاول
Fruit chaat, yoghurt || فروٹ چاٹ، دہی
See what is in your food || دیکھیں آپ کے کھانے میں کیا ہے
Pakistani food is already in the list. Pick it, and the app counts it for you. || پاکستانی کھانے فہرست میں پہلے سے ہیں۔ چنیں، حساب ایپ خود کرے گی۔
Chicken biryani || چکن بریانی
Boiled eggs || ابلے انڈے
Daal chana || دال چنا
Chicken karahi || چکن کڑاہی
Roti || روٹی
Dahi || دہی
Checked by || چیک کیا
Example || مثال
Log my lifts free for 7 days || 7 دن مفت لاگ شروع کریں
No payment now. It stops by itself after 7 days. || ابھی کوئی ادائیگی نہیں۔ 7 دن بعد خود بند ہو جاتا ہے۔
Free trial: {} || مفت ٹرائل: {}
Until {}. What you log stays saved. || {} تک۔ آپ کا لکھا ہوا محفوظ رہے گا۔
Your free week has ended || آپ کا مفت ہفتہ ختم ہو گیا
Look what you did this week || دیکھیں اس ہفتے آپ نے کیا کیا
Your lifts are saved || آپ کا ریکارڈ محفوظ ہے
{} workouts || {} ورزشیں
First time || پہلی بار
Or {} for 3 months. Save {}. || یا 3 مہینے {}۔ {} کی بچت۔
Keep my progress || میری پیش رفت جاری رکھیں
Your free trial || آپ کا مفت ٹرائل
Your free trial is on until {} || آپ کا مفت ٹرائل {} تک چل رہا ہے
What are the gym timings today? || آج جم کے اوقات کیا ہیں؟
How much is my fee, and when is it due? || میری فیس کتنی ہے اور کب تک دینی ہے؟
How can I renew or change my plan? || پلان کی تجدید یا تبدیلی کیسے ہوگی؟
I have paid online. Can you check my payment? || آن لائن ادائیگی کر دی ہے۔ کیا آپ چیک کر سکتے ہیں؟
Can I pause my membership? || کیا ممبرشپ کچھ عرصہ روکی جا سکتی ہے؟
Is a locker available? || کیا لاکر دستیاب ہے؟
How do I start personal training? || پرسنل ٹریننگ کیسے شروع ہوگی؟
I left something at the gym. Can you check? || میری کوئی چیز جم میں رہ گئی ہے۔ کیا آپ دیکھ سکتے ہیں؟
Sending || بھیجا جا رہا ہے
Seen || دیکھ لیا
Sent || بھیج دیا
Photo || تصویر
Delete photo || تصویر حذف کریں
Photo deleted || تصویر حذف ہو گئی
Message deleted || پیغام حذف ہو گیا
Voice message || آواز کا پیغام
🎤 Voice message || 🎤 آواز کا پیغام
PDF file || PDF فائل
You || آپ
Questions || سوالات
Quick questions || فوری سوالات
Quick replies || فوری جوابات
Attach || منسلک کریں
Attach a photo, file || تصویر یا فائل منسلک کریں
Send a photo || تصویر بھیجیں
Record a voice message || آواز کا پیغام ریکارڈ کریں
Delete recording || ریکارڈنگ حذف کریں
Send voice message || آواز کا پیغام بھیجیں
Newest messages || تازہ ترین پیغامات
No messages yet. || ابھی کوئی پیغام نہیں۔
No messages yet || ابھی کوئی پیغام نہیں
Add a message || پیغام لکھیں
Add a caption || عنوان لکھیں
Write a message || پیغام لکھیں
your message || آپ کا پیغام
Reply to {} || جواب: {}
Don’t reply to this message || اس پیغام کا جواب نہ دیں
Copy text || متن کاپی کریں
Delete {} || {} حذف کریں
Delete || حذف کریں
Reply || جواب دیں
React || ردِعمل
Couldn’t copy || کاپی نہیں ہو سکا
Tap again to delete it for everyone || سب کے لیے حذف کرنے کو دوبارہ دبائیں
Deleted || حذف ہو گیا
That message is further back || وہ پیغام اور پیچھے ہے
This file is too big. The limit is 8 MB. || یہ فائل بہت بڑی ہے۔ حد 8 MB ہے۔
Only PDF files can be sent. For anything else, send a photo of it. || صرف PDF فائل بھیجی جا سکتی ہے۔ باقی چیزوں کی تصویر بھیجیں۔
Voice message deleted || آواز کا پیغام حذف ہو گیا
No microphone was found. || مائیکروفون نہیں ملا۔
The microphone is blocked. Allow it for this app in your phone or browser settings, then try again. || مائیکروفون بند ہے۔ فون یا براؤزر کی سیٹنگز میں اجازت دیں، پھر کوشش کریں۔
The microphone is busy. Close other apps that use it and try again. || مائیکروفون مصروف ہے۔ دوسری ایپس بند کر کے دوبارہ کوشش کریں۔
This phone can’t record voice messages. || یہ فون آواز کا پیغام ریکارڈ نہیں کر سکتا۔
2 minutes is the longest. Send it, or record again. || زیادہ سے زیادہ 2 منٹ۔ بھیج دیں یا دوبارہ ریکارڈ کریں۔
That was too short. Tap the microphone, speak, then tap send. || بہت مختصر تھا۔ مائیکروفون دبائیں، بولیں، پھر بھیجیں۔
The {} couldn’t be sent. Check your internet and try again. || {} نہیں بھیجا جا سکا۔ انٹرنیٹ دیکھیں اور دوبارہ کوشش کریں۔
No internet connection. Check your connection and try again. || انٹرنیٹ نہیں ہے۔ کنکشن دیکھیں اور دوبارہ کوشش کریں۔
Active || فعال
Scan me || اسکین کریں
Payment || ادائیگی
Renewal || تجدید
at least || کم از کم
at most || زیادہ سے زیادہ
at least {} || کم از کم {}
at most {} || زیادہ سے زیادہ {}
Little exercise (desk job) || کم ورزش (دفتری کام)
Light: gym 1–3 days a week || ہلکی: ہفتے میں 1 سے 3 دن جم
Moderate: gym 3–5 days a week || درمیانی: ہفتے میں 3 سے 5 دن جم
Very active: gym 6–7 days / hard work || بہت زیادہ: 6 سے 7 دن جم / سخت کام
Lose weight (about ½ kg a week) || وزن کم کرنا (ہفتے میں تقریباً آدھا کلو)
Lose slowly (about ¼ kg a week) || آہستہ کم کرنا (ہفتے میں تقریباً پاؤ کلو)
Keep my weight || وزن برقرار رکھنا
Gain muscle (lean bulk) || مسلز بڑھانا
goal {} || ہدف {}
(goal {}) || (ہدف {})
Calories, last {} days || کیلوریز، آخری {} دن
Male || مرد
Female || خاتون
Work it out for me || میرے لیے حساب لگائیں
Age || عمر
Height (cm) || قد (سینٹی میٹر)
How active? || کتنے متحرک ہیں؟
Work out my goals || میرے ہدف نکالیں
Daily goals || روزانہ کے ہدف
Water (glasses) || پانی (گلاس)
(your calorie goal is {}) || (آپ کا کیلوری ہدف {} ہے)
Protein, carbs and fat add up to about {} kcal. || پروٹین، کاربز اور چکنائی مل کر تقریباً {} کیلوریز بنتے ہیں۔
Protein, carbs and fat add up to about {} kcal {}. || پروٹین، کاربز اور چکنائی مل کر تقریباً {} کیلوریز بنتے ہیں {}۔
Fill in age, height and weight first. || پہلے عمر، قد اور وزن لکھیں۔
Your body uses about || آپ کا جسم استعمال کرتا ہے، روزانہ تقریباً
a day. Goal set to || ۔ ہدف مقرر ہوا:
, with {} g protein. || ، {} گرام پروٹین کے ساتھ۔
Daily calories should be between 800 and 6000. || روزانہ کیلوریز 800 سے 6000 کے درمیان ہونی چاہئیں۔
Update available || نئی اپ ڈیٹ آ گئی
Tap to refresh || تازہ کرنے کے لیے دبائیں
Refreshing… || تازہ ہو رہی ہے…
Later || بعد میں
Language || زبان
Member app || ممبر ایپ
Sunday || اتوار
Monday || پیر
Tuesday || منگل
Wednesday || بدھ
Thursday || جمعرات
Friday || جمعہ
Saturday || ہفتہ
Sun || اتوار
Mon || پیر
Tue || منگل
Wed || بدھ
Thu || جمعرات
Fri || جمعہ
Sat || ہفتہ
{} g || {} گرام
Gents and ladies || جینٹس اور لیڈیز
Closed || بند
Monthly || ماہانہ
Annual || سالانہ
closed || بند
{} are part of || {} اس کا حصہ ہیں:
{} is part of || {} اس کا حصہ ہے:
is preparing it. It appears here once our medical supervisor has approved it. || کی طرف سے تیار ہو رہا ہے۔ ہمارے میڈیکل سپروائزر کی منظوری کے بعد یہاں آ جائے گا۔
{} sets, {} to {} reps, rest {} s || {} سیٹ، {} سے {} ریپس، {} سیکنڈ آرام
{} sets, {} reps, rest {} s || {} سیٹ، {} ریپس، {} سیکنڈ آرام
Pain / injury || درد / چوٹ
Quarterly || سہ ماہی
Monthly + PT || ماہانہ + پرسنل ٹریننگ
{}: visited || {}: حاضر
{} kcal plan || {} کیلوریز کا پلان
Fat loss || چربی میں کمی
Muscle gain || مسلز میں اضافہ
General fitness || عمومی فٹنس
3 eggs, 2 roti, tea || 3 انڈے، 2 روٹی، چائے
2 eggs, 1 roti, tea || 2 انڈے، 1 روٹی، چائے
Chicken, daal, salad || چکن، دال، سلاد
Chicken, daal, 1 roti, salad || چکن، دال، 1 روٹی، سلاد
Fish, rice, vegetables || مچھلی، چاول، سبزی
1 medium || 1 درمیانہ
{} of {} glasses || {2} میں سے {1} گلاس
Biceps || بائی سیپس
Triceps || ٹرائی سیپس
Quads || اگلی ران
Hamstrings || پچھلی ران
Calves || پنڈلیاں
Abs || پیٹ
Lower back || کمر کا نچلا حصہ
Forearms || کلائی اور بازو
Traps || گردن اور کندھے
Lats || کمر کے پہلو
Hips || کولہے
Treadmill || ٹریڈمل
Band || بینڈ
Bands || بینڈ
Kettlebell || کیٹل بیل
Bench || بینچ
Smith machine || سمتھ مشین
Forearms down, body in one straight line || کہنیوں سے کلائی تک بازو فرش پر، جسم ایک سیدھ میں
Squeeze your glutes and stomach || کولہے اور پیٹ کس کر رکھیں
Keep breathing || سانس لیتے رہیں
Put your knees down, or forearms on a table || گھٹنے نیچے رکھیں، یا بازو میز پر رکھیں
Lift one foot for a few seconds || چند سیکنڈ کے لیے ایک پاؤں اٹھائیں
Hands slightly wider than your shoulders || ہاتھ کندھوں سے ذرا زیادہ کھلے
Body in one straight line || جسم ایک سیدھ میں
Chest close to the floor, then push up || سینہ فرش کے قریب لائیں، پھر اوپر اٹھیں
Knees down, or hands on a table || گھٹنے نیچے رکھیں، یا ہاتھ میز پر رکھیں
Lower for 4 seconds || 4 سیکنڈ میں نیچے جائیں
Sit with legs forward, band round your feet || ٹانگیں آگے پھیلا کر بیٹھیں، بینڈ پیروں کے گرد
Sit tall and pull your elbows back || سیدھے بیٹھیں اور کہنیاں پیچھے کھینچیں
Let it go back slowly || آہستہ سے واپس جانے دیں
Use a lighter band || ہلکا بینڈ لیں
Hold the end for 2 seconds || آخر میں 2 سیکنڈ رکیں
Hands under shoulders, knees under hips || ہاتھ کندھوں کے نیچے، گھٹنے کولہوں کے نیچے
Reach the opposite arm and leg || مخالف بازو اور ٹانگ پھیلائیں
Hold for 2 seconds, hips level || 2 سیکنڈ رکیں، کولہے برابر رکھیں
Move only the leg || صرف ٹانگ ہلائیں
Hold for 5 seconds || 5 سیکنڈ رکیں
Lower back stays on the floor || کمر کا نچلا حصہ فرش سے لگا رہے
Reach the opposite arm and leg away || مخالف بازو اور ٹانگ دور پھیلائیں
Breathe out as you reach || پھیلاتے ہوئے سانس باہر نکالیں
Move only the legs || صرف ٹانگیں ہلائیں
Move slower and reach further || آہستہ کریں اور زیادہ دور پھیلائیں
Back flat on the wall || کمر دیوار سے لگی ہوئی
Slide down as far as is comfortable || جتنا آرام سے ہو سکے نیچے سرکیں
Keep breathing, never hold your breath || سانس لیتے رہیں، کبھی نہ روکیں
Stay higher on the wall || دیوار پر ذرا اونچے رہیں
Slide lower, thighs level with the floor || اور نیچے سرکیں، رانیں فرش کے برابر
On hands and knees || ہاتھوں اور گھٹنوں کے بل
Round your back slowly, then let it dip || کمر آہستہ سے اوپر گول کریں، پھر نیچے جھکنے دیں
Move only as far as is comfortable || صرف اتنا ہلیں جتنا آرام سے ہو
Smaller movement || حرکت کم کریں
Lie on your side, knees bent, feet together || کروٹ پر لیٹیں، گھٹنے مڑے، پاؤں ملے ہوئے
Open the top knee || اوپر والا گھٹنا کھولیں
Hips stay still || کولہے نہ ہلیں
Do it without a band || بینڈ کے بغیر کریں
Hold the top for 3 seconds || اوپر 3 سیکنڈ رکیں
Lie on your back, knees bent || کمر کے بل لیٹیں، گھٹنے مڑے ہوئے
Lower back stays gently on the floor || کمر کا نچلا حصہ نرمی سے فرش پر رہے
Reach side to side to touch your heels || باری باری دونوں طرف ایڑیوں کو چھوئیں
Keep your head on the floor || سر فرش پر رکھیں
Slow down and hold each side || آہستہ کریں اور ہر طرف رکیں
Soft knees, hands on hips || گھٹنے ذرا نرم، ہاتھ کولہوں پر
Push your hips back with a flat back || کمر سیدھی رکھ کر کولہے پیچھے لے جائیں
Squeeze your glutes to stand tall || کولہے کس کر سیدھے کھڑے ہوں
Stand a foot from a wall and touch it with your hips || دیوار سے ایک فٹ دور کھڑے ہوں اور کولہوں سے اسے چھوئیں
Hold a backpack close to your body || بیگ جسم کے قریب پکڑیں
Step one foot out as your arms go up || بازو اوپر کرتے ہوئے ایک پاؤں باہر رکھیں
Step back in, change sides || پاؤں واپس لائیں، طرف بدلیں
No jumping || بغیر اچھل کود
Arms only to shoulder height || بازو صرف کندھوں کی اونچائی تک
Add a small squat with each step || ہر قدم کے ساتھ چھوٹا اسکواٹ کریں
Stand on the band, hold it at your shoulders || بینڈ پر کھڑے ہوں، اسے کندھوں پر پکڑیں
Sit back and down || پیچھے اور نیچے بیٹھیں
Push up against the band || بینڈ کے زور کے خلاف اوپر اٹھیں
Pause for 2 seconds at the bottom || نیچے 2 سیکنڈ رکیں
Run on the spot, knees up || اپنی جگہ دوڑیں، گھٹنے اوپر
Land softly on the front of your feet || پاؤں کے اگلے حصے پر نرمی سے اتریں
Stand tall || سیدھے کھڑے رہیں
March in place || اپنی جگہ قدم اٹھائیں
Go faster || تیز کریں
Elbow under your shoulder || کہنی کندھے کے نیچے
Lift your hips into a straight line || کولہے اٹھا کر جسم سیدھ میں لائیں
Bend your knees and keep them down || گھٹنے موڑ کر نیچے رکھیں
Lift the top leg || اوپر والی ٹانگ اٹھائیں
Squat halfway down || آدھا نیچے بیٹھیں
Jump up, land softly || اوپر اچھلیں، نرمی سے اتریں
Settle before the next one || اگلی بار سے پہلے سنبھل جائیں
Bodyweight squat without the jump || بغیر اچھلے عام اسکواٹ کریں
Jump higher || زیادہ اونچا اچھلیں
Back and arms on the wall || کمر اور بازو دیوار سے لگے
Slide your arms up, then down || بازو اوپر سرکائیں، پھر نیچے
Ribs stay down || پسلیاں باہر نہ نکالیں
Slide less high || کم اونچا سرکائیں
Step forward a little less from the wall and slow down || دیوار کے ذرا قریب رہیں اور آہستہ کریں
Arms out to the sides || بازو دونوں طرف پھیلائیں
Small circles, then bigger || پہلے چھوٹے دائرے، پھر بڑے
Change direction halfway || آدھے وقت پر سمت بدلیں
Lower your arms a little || بازو تھوڑے نیچے کریں
Chair against a wall || کرسی دیوار کے ساتھ رکھیں
Lower slowly until you touch the seat || آہستہ نیچے جائیں جب تک کرسی نہ چھو لیں
Lean forward a little and stand up without using your hands || ذرا آگے جھکیں اور ہاتھوں کے سہارے کے بغیر کھڑے ہوں
Use your hands on your thighs, or a higher seat || ہاتھ رانوں پر رکھیں، یا اونچی کرسی لیں
Take 4 seconds to sit down || بیٹھنے میں 4 سیکنڈ لیں
On hands and knees, back flat || ہاتھوں اور گھٹنوں کے بل، کمر سیدھی
Push one heel up to the ceiling, knee bent || گھٹنا مڑا رکھیں اور ایک ایڑی چھت کی طرف اٹھائیں
Do not let your lower back sag || کمر کا نچلا حصہ نیچے نہ جھکنے دیں
Lift less, and rest on your forearms || کم اٹھائیں، اور بازوؤں کے بل ٹکیں
Palms face each other || ہتھیلیاں آمنے سامنے
Elbows by your sides || کہنیاں پہلوؤں کے ساتھ
Lower slowly || آہستہ نیچے لائیں
Use lighter weights || ہلکا وزن لیں
Take 4 seconds to lower || نیچے لانے میں 4 سیکنڈ لیں
Hands on hips, feet apart || ہاتھ کولہوں پر، پاؤں کھلے
Slow, wide circles || آہستہ، بڑے دائرے
Smaller circles || چھوٹے دائرے
Take a wide step to the side || ایک طرف بڑا قدم لیں
Other foot crosses behind || دوسرا پاؤں پیچھے سے گزاریں
Stay low and change sides || نیچے رہیں اور طرف بدلیں
Smaller steps || چھوٹے قدم
Go lower and faster || زیادہ نیچے اور تیز کریں
One foot in front, one behind, stay in that position || ایک پاؤں آگے، ایک پیچھے، اسی حالت میں رہیں
Lower straight down || سیدھا نیچے جائیں
Keep your body tall || جسم سیدھا رکھیں
Hold a wall and go halfway down || دیوار پکڑیں اور آدھا نیچے جائیں
Lower for 4 seconds each time || ہر بار 4 سیکنڈ میں نیچے جائیں
Fill a backpack with books or water bottles || بیگ میں کتابیں یا پانی کی بوتلیں بھریں
Hinge at the hips with a flat back || کمر سیدھی رکھ کر کولہوں سے جھکیں
Pull your elbows back to your pockets || کہنیاں پیچھے جیب کی طرف کھینچیں
Use a lighter bag and rest one hand on a chair || ہلکا بیگ لیں اور ایک ہاتھ کرسی پر رکھیں
Hold the top for 2 seconds, or add weight || اوپر 2 سیکنڈ رکیں، یا وزن بڑھائیں
Hands on a wall, one foot back || ہاتھ دیوار پر، ایک پاؤں پیچھے
Back heel down, knee straight || پچھلی ایڑی نیچے، گھٹنا سیدھا
Lean in gently || نرمی سے آگے جھکیں
Bring the back foot closer || پچھلا پاؤں ذرا قریب لائیں
Kneel and sit back towards your heels || گھٹنوں کے بل ہو کر پیچھے ایڑیوں کی طرف بیٹھیں
Reach your arms forward || بازو آگے پھیلائیں
Breathe slowly || آہستہ سانس لیں
Put a pillow under your hips || کولہوں کے نیچے تکیہ رکھیں
Lift one bent knee out to the side || ایک مڑا ہوا گھٹنا باہر کی طرف اٹھائیں
Keep your weight even on both hands || وزن دونوں ہاتھوں پر برابر رکھیں
Lift only as far as you can without leaning || صرف اتنا اٹھائیں کہ جسم ایک طرف نہ جھکے
Lie on your back, feet close to your hips || کمر کے بل لیٹیں، پاؤں کولہوں کے قریب
Push through your heels and lift || ایڑیوں پر زور دے کر کولہے اٹھائیں
Squeeze at the top, do not arch your back || اوپر کولہے کسیں، کمر کو کمان نہ بنائیں
Lift halfway || آدھا اٹھائیں
One leg at a time || ایک وقت میں ایک ٹانگ
Hold one weight at your chest || ایک وزن سینے کے پاس پکڑیں
Sit down between your knees || گھٹنوں کے درمیان نیچے بیٹھیں
Use no weight || وزن کے بغیر کریں
Pause for 3 seconds at the bottom || نیچے 3 سیکنڈ رکیں
Knees down, body straight from head to knees || گھٹنے نیچے، سر سے گھٹنوں تک جسم سیدھا
Hands slightly wider than shoulders || ہاتھ کندھوں سے ذرا زیادہ کھلے
Lower with control, then push up || سنبھل کر نیچے جائیں، پھر اوپر اٹھیں
Do it on a table or wall || میز یا دیوار پر کریں
Lower for 4 seconds, or do full push-ups || 4 سیکنڈ میں نیچے جائیں، یا پورے پش اپ کریں
Hips high, like an upside-down V || کولہے اونچے، الٹے V کی طرح
Bend your elbows and lower the top of your head towards the floor || کہنیاں موڑیں اور سر کا اوپری حصہ فرش کی طرف لائیں
Push back up || واپس اوپر اٹھیں
Do a table push-up instead || اس کی جگہ میز پر پش اپ کریں
Put your feet on a low step || پاؤں نیچی سیڑھی پر رکھیں
Hands on the wall at chest height || ہاتھ سینے کی اونچائی پر دیوار پر
Bring your chest to the wall, then push away || سینہ دیوار کی طرف لائیں، پھر پیچھے دھکیلیں
Stand closer to the wall || دیوار کے قریب کھڑے ہوں
Step further back || اور پیچھے کھڑے ہوں
Elbows pinned to your sides || کہنیاں پہلوؤں سے لگی رہیں
No swinging || جھولا نہ دیں
Lower slowly, straighten fully || آہستہ نیچے لائیں، بازو پورا سیدھا کریں
Use lighter weights, or one arm at a time || ہلکا وزن لیں، یا ایک وقت میں ایک بازو
Soft knees || گھٹنے ذرا نرم رکھیں
Jump the feet out as the arms go up || بازو اوپر جاتے ہوئے اچھل کر پاؤں کھولیں
Land softly || نرمی سے اتریں
Step jack, without jumping || بغیر اچھلے اسٹیپ جیک کریں
Small bend in your elbows || کہنیاں ذرا سی مڑی ہوئی
Lift to shoulder height, no higher || کندھوں کی اونچائی تک اٹھائیں، اس سے اوپر نہیں
Use lighter weights or water bottles || ہلکا وزن یا پانی کی بوتلیں لیں
Hold the top for 2 seconds || اوپر 2 سیکنڈ رکیں
Lie on your back, knees above your hips || کمر کے بل لیٹیں، گھٹنے کولہوں کے اوپر
Lower one foot to tap the floor || ایک پاؤں نیچے لا کر فرش کو چھوئیں
Lower back stays still || کمر کا نچلا حصہ نہ ہلے
Keep one foot on the floor || ایک پاؤں فرش پر رکھیں
Straighten the leg a little more || ٹانگ تھوڑی اور سیدھی کریں
Step one foot back and lower gently || ایک پاؤں پیچھے رکھیں اور نرمی سے نیچے جائیں
Front heel stays down || اگلی ایڑی نیچے رہے
Push through the front foot to stand || اگلے پاؤں پر زور دے کر کھڑے ہوں
Hold a wall and make a smaller step || دیوار پکڑیں اور چھوٹا قدم لیں
Hold water bottles or a backpack || پانی کی بوتلیں یا بیگ پکڑیں
Soft knees, hands up by your face || گھٹنے نرم، ہاتھ چہرے کے پاس
Punch and turn your hips || مکا ماریں اور کولہے گھمائیں
Bring the hand straight back || ہاتھ سیدھا واپس لائیں
Slower punches || آہستہ مکے
Add a small squat after every 4 punches || ہر 4 مکوں کے بعد چھوٹا اسکواٹ کریں
Lie on your front, arms forward || پیٹ کے بل لیٹیں، بازو آگے
Lift arms and legs a little || بازو اور ٹانگیں تھوڑی سی اٹھائیں
Breathe, do not throw your head back || سانس لیں، سر پیچھے نہ جھٹکیں
Lift one arm and the opposite leg || ایک بازو اور مخالف ٹانگ اٹھائیں
Hold for longer each time || ہر بار زیادہ دیر رکیں
Use a heavy table or counter that cannot slide || بھاری میز یا کاؤنٹر لیں جو پھسلے نہیں
Body straight from head to heels || سر سے ایڑیوں تک جسم سیدھا
Lower your chest to the edge, elbows not flared || سینہ کنارے تک لائیں، کہنیاں باہر نہ پھیلیں
Do it on a wall || دیوار پر کریں
Use a lower, solid surface || نیچی اور مضبوط سطح استعمال کریں
Short band above your knees || چھوٹا بینڈ گھٹنوں کے اوپر
Small squat, step to the side || چھوٹا اسکواٹ، ایک طرف قدم لیں
Keep the band tight || بینڈ کسا ہوا رکھیں
Stand taller || ذرا سیدھے کھڑے ہوں
Put the band at your ankles || بینڈ ٹخنوں پر رکھیں
Lift your knees and swing your arms || گھٹنے اٹھائیں اور بازو ہلائیں
Small steps || چھوٹے قدم
Knees to hip height || گھٹنے کولہوں کی اونچائی تک
Arms straight in front at chest height || بازو سینے کی اونچائی پر سیدھے سامنے
Pull the band apart || بینڈ دونوں طرف کھینچیں
Shoulders down || کندھے نیچے
Hold for 2 seconds || 2 سیکنڈ رکیں
Band across your upper back, one end in each hand || بینڈ اوپری کمر کے پیچھے سے، ایک ایک سرا دونوں ہاتھوں میں
Push forward until your arms are straight || بازو سیدھے ہونے تک آگے دھکیلیں
Come back slowly || آہستہ واپس آئیں
Take 3 seconds to come back || واپس آنے میں 3 سیکنڈ لیں
Feet shoulder width, toes slightly out || پاؤں کندھوں جتنے کھلے، پنجے ذرا باہر کی طرف
Sit back and down, chest up || پیچھے اور نیچے بیٹھیں، سینہ اوپر
Push the floor away through your whole foot || پورے پاؤں سے فرش کو دبا کر اٹھیں
Hold a door frame or table and go halfway down || دروازے کی چوکھٹ یا میز پکڑیں اور آدھا نیچے جائیں
Lie on your front, arms up in a Y || پیٹ کے بل لیٹیں، بازو Y کی شکل میں اوپر
Lift your arms, thumbs up || بازو اٹھائیں، انگوٹھے اوپر
Keep your neck long, eyes on the floor || گردن سیدھی، نظر فرش پر
Do one arm at a time || ایک وقت میں ایک بازو
One heel forward, that knee almost straight || ایک ایڑی آگے، وہی گھٹنا تقریباً سیدھا
Lean from the hips with a flat back || کمر سیدھی رکھ کر کولہوں سے جھکیں
Gentle stretch, no bouncing || ہلکا کھنچاؤ، جھٹکے نہ دیں
Bend the knee more || گھٹنا زیادہ موڑیں
On hands and knees, one hand behind your head || ہاتھوں اور گھٹنوں کے بل، ایک ہاتھ سر کے پیچھے
Turn your elbow up to the ceiling || کہنی چھت کی طرف گھمائیں
Eyes follow the elbow || نظر کہنی کے ساتھ رہے
Turn less || کم گھمائیں
One knee on a cushion, other foot in front || ایک گھٹنا گدی پر، دوسرا پاؤں آگے
Tuck your hips under and lean forward || کولہے اندر کریں اور آگے جھکیں
Stretch in the front of the hip || کولہے کے اگلے حصے میں کھنچاؤ محسوس ہو
Do it standing, with one foot back || کھڑے ہو کر کریں، ایک پاؤں پیچھے
Stand on the band || بینڈ پر کھڑے ہوں
Push up from your shoulders || کندھوں سے اوپر دھکیلیں
Keep your ribs down, do not lean back || پسلیاں باہر نہ نکالیں، پیچھے نہ جھکیں
One arm at a time || ایک وقت میں ایک بازو
Take 3 seconds to come down || نیچے آنے میں 3 سیکنڈ لیں
Lean slightly forward, arms up || ذرا آگے جھکیں، بازو اوپر
Pull your arms down as one knee comes up || ایک گھٹنا اوپر آئے تو بازو نیچے کھینچیں
Same side first, then change || پہلے ایک ہی طرف، پھر بدلیں
Slower, and lift the knee lower || آہستہ کریں، اور گھٹنا کم اٹھائیں
Lie on the floor, knees bent || فرش پر لیٹیں، گھٹنے مڑے ہوئے
Lower until your upper arms touch the floor || نیچے لائیں جب تک کہنیوں سے اوپر کے بازو فرش کو نہ چھو لیں
Push up, then lower slowly || اوپر دھکیلیں، پھر آہستہ نیچے لائیں
Pause for 2 seconds on the floor || فرش پر 2 سیکنڈ رکیں
One hand on a chair, back flat || ایک ہاتھ کرسی پر، کمر سیدھی
Pull your elbow to your pocket || کہنی جیب کی طرف کھینچیں
Use a lighter weight || ہلکا وزن لیں
Lie on your side in a straight line || کروٹ پر سیدھے لیٹیں
Lift the top leg with the toes facing forward || اوپر والی ٹانگ اٹھائیں، پنجے سامنے کی طرف
Lower slowly, do not swing || آہستہ نیچے لائیں، جھولا نہ دیں
Bend the bottom knee and lift less || نیچے والا گھٹنا موڑیں اور کم اٹھائیں
Hold a wall for balance || توازن کے لیے دیوار پکڑیں
Rise as high as you can || جتنا ہو سکے ایڑیاں اٹھائیں
Use both hands on the wall || دونوں ہاتھ دیوار پر رکھیں
Forearm on a door frame, elbow at shoulder height || بازو دروازے کی چوکھٹ پر، کہنی کندھے کی اونچائی پر
Turn gently away || نرمی سے دوسری طرف مڑیں
Stop if the shoulder hurts || کندھے میں درد ہو تو رک جائیں
Lower your elbow || کہنی نیچے کریں
Strong plank on your hands || ہاتھوں کے بل مضبوط پلینک
Step one knee in, then change || ایک گھٹنا اندر لائیں، پھر بدلیں
Hips stay low and still || کولہے نیچے اور ساکن رہیں
Put your hands on a table || ہاتھ میز پر رکھیں
Go faster, but keep your hips still || تیز کریں، مگر کولہے نہ ہلیں
Stand tall, hands by your head || سیدھے کھڑے ہوں، ہاتھ سر کے پاس
Bring one knee up towards the opposite elbow || ایک گھٹنا مخالف کہنی کی طرف اوپر لائیں
Stand tall again before you change sides || طرف بدلنے سے پہلے دوبارہ سیدھے کھڑے ہوں
Hold a wall and lift the knee lower || دیوار پکڑیں اور گھٹنا کم اٹھائیں
Slow it down and hold each side || آہستہ کریں اور ہر طرف رکیں
Lie on your back, one foot down, other leg lifted || کمر کے بل لیٹیں، ایک پاؤں نیچے، دوسری ٹانگ اٹھی ہوئی
Push through the heel and lift your hips || ایڑی پر زور دے کر کولہے اٹھائیں
Keep both hips level || دونوں کولہے برابر رکھیں
Do it with both feet on the floor || دونوں پاؤں فرش پر رکھ کر کریں
Feet hip width, stomach tight || پاؤں کولہوں جتنے کھلے، پیٹ کسا ہوا
Do not lean back || پیچھے نہ جھکیں
Sit on a chair, or one arm at a time || کرسی پر بیٹھ کر کریں، یا ایک وقت میں ایک بازو
Soft knees, flat back || گھٹنے نرم، کمر سیدھی
Push your hips back, weights close to your legs || کولہے پیچھے لے جائیں، وزن ٹانگوں کے قریب
Take 4 seconds to go down || نیچے جانے میں 4 سیکنڈ لیں
{} s || {} سیکنڈ
breakfast || ناشتہ
lunch || دوپہر کا کھانا
dinner || رات کا کھانا
snacks || ہلکی غذا
{} glasses of {} || {2} میں سے {1} گلاس
{} each side || ہر طرف {}
{} s each side || ہر طرف {} سیکنڈ
I understand || مجھے سمجھ آ گئی
Ladies: strong start || لیڈیز: مضبوط آغاز
Ladies: lower body and core || لیڈیز: نچلا جسم اور کور
Ladies: fat loss, no jumping || لیڈیز: چربی میں کمی، بغیر اچھل کود
Ladies: arms, shoulders and posture || لیڈیز: بازو، کندھے اور جسم کی ساخت
Ladies: 15-minute express || لیڈیز: 15 منٹ ایکسپریس
Oils, spreads & extras || تیل، مکھن اور دیگر
Nuts & seeds || خشک میوے اور بیج
Chicken dishes || چکن کے کھانے
Vegetables || سبزیاں
Beef, mutton & fish || گائے، مٹن اور مچھلی
Breads || روٹی اور نان
Eggs & dairy || انڈے اور دودھ
Fruits || پھل
Sweets & desserts || میٹھا
Rice || چاول
Fast food || فاسٹ فوڈ
Street food & snacks || چاٹ اور ہلکے کھانے
Drinks & snacks || مشروبات اور ہلکی غذا
BBQ & kebabs || باربی کیو اور کباب
Daal & beans || دالیں اور پھلیاں
Gym & protein || جم اور پروٹین
`;

/* ---------- finding the Urdu for a piece of text ---------- */
const UR_ANY = /^(Member since|With us since|Goals set by|\{\} kg since|Ends|Ended|by|Get|Day|until|with|With|Set \{\} of|Next:|Next|Last:|Last|Then:|Best|was|Rest|Until|Reply to|Delete|Removed|Add to|Added to|No food|on|Unlock|Today:|Back to|Expected|sold per|Offer ends|goal|\(goal|Save|New video|Reply from|Message from|Started at|at least|at most|Copied|Checked|Sets of|Free trial|Full body|Express|Steady) ?|^\{\}(:|,| is locked| (is|are) part of| days a week, \{\}$)|active until|until \{\}$/, UR_MAP = new Map(), UR_PAT = [];
if (UR_ON) {
  UR_LINES.trim().split('\n').forEach(l => {
    const i = l.indexOf(' || '); if (i < 1) return;
    const en = l.slice(0, i).trim(), ur = l.slice(i + 4).trim();
    if (!/\{\}|\((?:s|es)\)/.test(en)) { if (!UR_MAP.has(en)) UR_MAP.set(en, ur); return; }
    const rx = en.replace(/[.*+?^$|[\]\\()]/g, '\\$&').replace(/\\\((e?s)\\\)/g, (_, x) => `(?:${x})?`)
      // a short line ("{} of {}", "{} min") only fits numbers, so a sentence somebody wrote is never taken apart; names only where the English says enough
      .replace(/\{\}/g, !/×/.test(en) && (UR_ANY.test(en) || en.replace(/\{\}|\(e?s\)/g, '').replace(/[^A-Za-z]/g, '').length > 11) ? '(.{1,70}?)' : '((?:Rs )?[\\d.,½¼¾+−-]+(?:[–-]\\d+)?(?: kg| g)?)');
    UR_PAT.push([new RegExp(`^${rx}$`), ur, en.replace(/\{\}/g, '').length]);
  });
  UR_PAT.sort((a, b) => b[2] - a[2]);      // the most exact line wins
}
const UR_MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Sept: 8, Oct: 9, Nov: 10, Dec: 11, January: 0, February: 1, March: 2, April: 3, June: 5, July: 6, August: 7, September: 8, October: 9, November: 10, December: 11 };
const urClock = (h, m, p) => { h = Number(h) % 12 + (/p/i.test(p) ? 12 : 0); return urTime(`${h}:${m || '00'}`).replace(/:00$/, ' بجے'); };
// English words or sums inside an Urdu line keep their own left-to-right order
const urIso = s => /[A-Za-z]|\d\s*[×x\/+–-]\s*\d/.test(s) && !/^[\u2066]/.test(s) ? `\u2066${s}\u2069` : s;
function urText(s, deep = 0) {
  const t = s.replace(/\s+/g, ' ').trim(); if (!t || deep > 4) return null;
  if (UR_MAP.has(t)) return UR_MAP.get(t);
  if (!/[A-Za-z]/.test(t)) return null;
  let m;
  if (/^[A-Z]{1,4}-?\d+$/.test(t)) return deep ? urIso(t) : null;      // a member or receipt number
  if ((m = t.match(/^([\d.½¼¾]+) ([a-z ]+)$/)) && typeof UR_UNITS === 'object' && UR_UNITS[m[2]] && !UR_MAP.has(m[2])) return `${m[1]} ${(m[1] !== '1' && UR_UNITS[m[2]][1]) || UR_UNITS[m[2]][0]}`;
  if ((m = t.match(/^(.+), (\d\d?):(\d\d)$/)) && urText(m[1], 4)) return `${urText(m[1], 4)}، ${urTime(m[2] + ':' + m[3])}`;
  if ((m = t.match(/^(?:Rs|PKR)\s?([\d,.]+)$/))) return `${m[1]} روپے`;
  if ((m = t.match(/^(?:((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*),? )?(\d{1,2}) ([A-Z][a-z]{2,8})(?:,? (\d{4}))?(?:,? (?:at )?(\d{1,2}):(\d\d) ?(am|pm))?$/i)) && m[3] in UR_MON) return `${m[1] && UR_MAP.get(m[1]) ? UR_MAP.get(m[1]) + '، ' : ''}${m[2]} ${UR_MONTHS[UR_MON[m[3]]]}${m[4] ? ' ' + m[4] : ''}${m[5] ? '، ' + urClock(m[5], m[6], m[7]) : ''}`;
  if ((m = t.match(/^([A-Z][a-z]{2,8}) (\d{4})$/)) && m[1] in UR_MON) return `${UR_MONTHS[UR_MON[m[1]]]} ${m[2]}`;
  if ((m = t.match(/^(\d{1,2})(?::(\d\d))? ?(am|pm)$/i))) return urClock(m[1], m[2], m[3]);
  if ((m = t.match(/^(\d{1,2}(?::\d\d)? ?(?:am|pm)?) ?(?:–|-|to) ?(\d{1,2}(?::\d\d)? ?(?:am|pm))$/i))) { const a = /m$/i.test(m[1]) ? m[1] : m[1] + m[2].slice(-2); return `${urText(a, 9) || urText(a)} سے ${urText(m[2])}`; }
  const val = v => urText(v, deep + 1) ?? urIso(v);
  if (/ · /.test(t)) { const P = t.replace(/^· /, '').split(' · '), U = P.map(x => urText(x, deep + 1)); if (U.some(u => u !== null)) return (/^· /.test(t) ? '· ' : '') + U.map((u, i) => u ?? urIso(P[i])).join(' · '); }
  for (const [rx, ur] of UR_PAT) { m = t.match(rx); if (m) { let k = 0; return ur.replace(/\{(\d?)\}/g, (_, n) => val(m[n ? +n : ++k] || '')); } }
  if ((m = t.match(/^([●✓▶+·]|, ) ?(.+)$/)) && (k => k !== null)(urText(m[2], deep + 1))) return `${m[1]} ${urText(m[2], deep + 1)}`;
  if (/, /.test(t) && t.length < 90) { const P = t.split(', '), U = P.map(x => urText(x, deep + 1)); if (U.every(u => u !== null)) return U.join('، '); }
  return null;
}

/* ---------- putting it on the screen ---------- */
// never touched: what people typed, chat messages, names, the diet plan's own Urdu, the payment receipt, and the privacy notice (it has both languages)
const UR_SKIP = 'script, style, textarea, svg, [lang]:not(html), [data-en], .ch-m, .cl-last, .receipt, .mb-privacy, .mb-top strong, .pass-name, .ll-hi h1, .ll-phone';
const UR_ATTR = ['placeholder', 'aria-label', 'title'];
function urNode(n) {
  const el = n.parentElement, s = n.nodeValue; if (!el || !/[A-Za-z×]|\d[ -]+\d|\+\d/.test(s) || n._ur === s || el.closest(UR_SKIP) && !(el.matches('.cl-last, .cl-last *') && /^(Ask about|With Giants|No messages)/.test(s))) return;
  const u = urText(s);
  if (u === null) { if (/[.,:!?)+\d]/.test(s) && /[A-Za-z]|\d\s*[×–-]|\d \d|\+\d/.test(s) && !/[\u2066\u0600-\u06ff]/.test(s)) n.nodeValue = s.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1\u2066$2\u2069$3'); n._ur = n.nodeValue; return; }
  n.nodeValue = s.match(/^\s*/)[0].slice(0, 1) + u + s.match(/\s*$/)[0].slice(0, 1); n._ur = n.nodeValue; el.setAttribute('data-u', '');
}
function urTree(el) {
  if (el.nodeType === 3) return urNode(el);
  if (el.nodeType !== 1 || el.closest('script, style, svg, [data-en]')) return;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), L = []; while (w.nextNode()) L.push(w.currentNode); L.forEach(urNode);
  [el, ...el.querySelectorAll('[placeholder], [aria-label], [title]')].forEach(x => UR_ATTR.forEach(a => urAttr(x, a)));
}
function urAttr(x, a) { const v = x.getAttribute?.(a); if (!v || !/[A-Za-z]/.test(v)) return; const u = v === 'Back' ? 'واپس' : urText(v); if (u !== null && u !== v) x.setAttribute(a, u); }
if (UR_ON) {
  const h = document.documentElement; h.lang = 'ur'; h.dir = 'rtl'; h.classList.add('ur');
  urTree(document.body);
  new MutationObserver(L => L.forEach(m => m.type === 'childList' ? m.addedNodes.forEach(urTree) : m.type === 'attributes' ? urAttr(m.target, m.attributeName) : urNode(m.target)))
    .observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: UR_ATTR });
  const ask = window.confirm.bind(window);
  const Q = { 'Remove this exercise and its saved sets from this day?': 'یہ ورزش اور اس کے محفوظ سیٹ اس دن سے ہٹا دیں؟', 'Delete this photo for everyone in this chat?': 'یہ تصویر سب کے لیے حذف کر دیں؟', 'Delete this voice message for everyone in this chat?': 'یہ آواز کا پیغام سب کے لیے حذف کر دیں؟' };
  window.confirm = t => ask(Q[t] || t);
}
