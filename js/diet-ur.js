// Diet plans in Urdu: used by the printed plan (staff app) and the member app's Food tab.
// Foods carry their own Urdu names; this file has the amounts, meal names, labels and common words.
const UR_SLOTS = { sehri: 'سحری', breakfast: 'ناشتہ', midmorning: 'دوپہر سے پہلے', lunch: 'دوپہر کا کھانا', evening: 'شام کی ہلکی غذا', pre: 'ورزش سے پہلے', post: 'ورزش کے بعد', iftar: 'افطار', dinner: 'رات کا کھانا', bed: 'سونے سے پہلے' };
// goal: [as a label, plan title]
const UR_GOALS = { 'Fat loss': ['چربی میں کمی', 'چربی میں کمی کا غذائی پلان'], 'Muscle gain': ['مسلز میں اضافہ', 'مسلز میں اضافے کا غذائی پلان'], 'Keep my weight': ['وزن برقرار رکھنا', 'وزن برقرار رکھنے کا غذائی پلان'], 'General health': ['عمومی صحت', 'عمومی صحت کا غذائی پلان'], 'Sports performance': ['کھیل میں بہتر کارکردگی', 'کھیلوں کے لیے غذائی پلان'] };
// unit: [one, two or more]
const UR_UNITS = { almonds: ['بادام'], bar: ['بار'], bhatura: ['بھٹورا', 'بھٹورے'], biscuits: ['بسکٹ'], bowl: ['پیالہ', 'پیالے'], breast: ['سینے کا ٹکڑا', 'سینے کے ٹکڑے'], bun: ['بن'], 'bun kebab': ['بن کباب'], burger: ['برگر'], can: ['کین'], cashews: ['کاجو'],
  chops: ['چانپ', 'چانپیں'], cob: ['بھٹہ', 'بھٹے'], cup: ['کپ'], 'cup cooked': ['کپ پکے ہوئے'], dates: ['کھجور', 'کھجوریں'], egg: ['انڈا', 'انڈے'], eggs: ['انڈا', 'انڈے'], 'egg white': ['انڈے کی سفیدی', 'انڈوں کی سفیدی'], fruit: ['عدد'], g: ['گرام'], glass: ['گلاس'], halves: ['آدھی گری', 'آدھی گریاں'],
  handful: ['مٹھی'], kebab: ['کباب'], 'koftay with gravy': ['کوفتہ شوربے کے ساتھ', 'کوفتے شوربے کے ساتھ'], kulcha: ['کلچہ', 'کلچے'], kulfi: ['قلفی', 'قلفیاں'], laddu: ['لڈو'], 'leg piece': ['لیگ پیس'], medium: ['عدد درمیانہ', 'عدد درمیانے'], 'medium roti': ['درمیانی روٹی', 'درمیانی روٹیاں'], naan: ['نان'],
  paratha: ['پراٹھا', 'پراٹھے'], piece: ['ٹکڑا', 'ٹکڑے'], pieces: ['ٹکڑا', 'ٹکڑے'], pistachios: ['پستہ', 'پستے'], plate: ['پلیٹ', 'پلیٹیں'], puri: ['پوری', 'پوریاں'], quarter: ['چوتھائی حصہ', 'چوتھائی حصے'], roll: ['رول'], roti: ['روٹی', 'روٹیاں'], samosa: ['سموسہ', 'سموسے'], sandwich: ['سینڈوچ'],
  scoop: ['اسکوپ'], serving: ['حصہ', 'حصے'], shawarma: ['شوارما', 'شوارمے'], slice: ['سلائس'], 'small pack': ['چھوٹا پیکٹ', 'چھوٹے پیکٹ'], tablespoon: ['کھانے کا چمچ', 'کھانے کے چمچ'], teaspoon: ['چائے کا چمچ', 'چائے کے چمچ'], ml: ['ملی لیٹر'] };
// common words for allergies and foods to avoid; anything else stays as the trainer typed it
const UR_WORDS = { peanut: 'مونگ پھلی', peanuts: 'مونگ پھلی', nuts: 'خشک میوے', 'tree nuts': 'خشک میوے', almonds: 'بادام', walnuts: 'اخروٹ', egg: 'انڈے', eggs: 'انڈے', milk: 'دودھ', dairy: 'دودھ سے بنی چیزیں', lactose: 'لیکٹوز (دودھ)', fish: 'مچھلی', shellfish: 'جھینگے اور خول والی سمندری غذا', shrimp: 'جھینگے', prawns: 'جھینگے', wheat: 'گندم', gluten: 'گلوٹن (گندم)', soy: 'سویا', soya: 'سویا', sesame: 'تل', chickpeas: 'چنے', lentils: 'دالیں', chicken: 'مرغی', beef: 'گائے کا گوشت',
  'cold drinks': 'کولڈ ڈرنکس', 'soft drinks': 'کولڈ ڈرنکس', 'bakery items': 'بیکری کی چیزیں', bakery: 'بیکری کی چیزیں', 'fried food': 'تلی ہوئی چیزیں', 'fried foods': 'تلی ہوئی چیزیں', sweets: 'مٹھائی', mithai: 'مٹھائی', sugar: 'چینی', salt: 'نمک', 'extra salt': 'اضافی نمک', pickle: 'اچار', achar: 'اچار', juice: 'جوس', juices: 'جوس', 'packed juice': 'ڈبے کا جوس', 'packed juices': 'ڈبے کا جوس', 'fast food': 'فاسٹ فوڈ', 'junk food': 'فاسٹ فوڈ', chips: 'چپس', biscuits: 'بسکٹ', ghee: 'گھی', oil: 'تیل', butter: 'مکھن', paratha: 'پراٹھا', rice: 'چاول', naan: 'نان', 'white bread': 'سفید ڈبل روٹی', 'red meat': 'سرخ گوشت', 'organ meat': 'کلیجی اور مغز', 'energy drinks': 'انرجی ڈرنکس', 'ice cream': 'آئس کریم', chocolate: 'چاکلیٹ', 'late night snacks': 'رات گئے کھانا', smoking: 'سگریٹ نوشی' };
const UR_MONTHS = ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر'];
const urDay = d => { const [y, m, x] = String(d).slice(0, 10).split('-').map(Number); return `${x} ${UR_MONTHS[m - 1]} ${y}`; };
const urTime = t => { const [h, m] = String(t).split(':').map(Number); return `${h < 4 ? 'رات' : h < 12 ? 'صبح' : h < 16 ? 'دوپہر' : h < 19 ? 'شام' : 'رات'} ${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`; };
const isUrdu = s => /[\u0600-\u06ff]/.test(s || '');
// a list typed as "Peanuts, eggs": known words in Urdu; keep adds the English after each (allergies, so nothing is missed)
function urWords(s, keep) {
  if (!s || isUrdu(s)) return esc(s || '');
  const parts = s.replace(/[.\s]+$/, '').split(/\s*[,;\n]\s*|\s+and\s+/i).filter(Boolean);
  if (!parts.some(p => UR_WORDS[p.toLowerCase()])) return `<bdi dir="ltr">${esc(s)}</bdi>`;
  return parts.map(p => { const u = UR_WORDS[p.toLowerCase()]; return u ? u + (keep ? ` <bdi dir="ltr">(${esc(p)})</bdi>` : '') : `<bdi dir="ltr">${esc(p)}</bdi>`; }).join('، ');
}
const urName = i => i.name_ur ? esc(i.name_ur) : `<bdi dir="ltr">${esc(i.name)}</bdi>`;
const urTitle = p => /diet plan$/i.test(p.title || '') && UR_GOALS[p.goal] ? UR_GOALS[p.goal][1] : isUrdu(p.title) ? p.title : 'غذائی پلان';
const urGoal = g => UR_GOALS[g]?.[0] || g || '–';
// keep "1½" in order inside right-to-left text (otherwise it shows as ½1)
const urNum = v => `<bdi dir="ltr" class="un">${dietNice(v)}</bdi>`;
function dietAmountUr(i) {
  const q = Number(i.qty) || 0, s = String(i.serving || ''), x = dietParse(s);
  const en = () => `<bdi dir="ltr">${esc(dietAmount(i))}</bdi>`;
  if (/^2-egg omelette$/i.test(s)) return q === 1 ? `${urNum(2)} انڈوں کا آملیٹ` : `${urNum(q)} آملیٹ (2 انڈوں والے)`;
  if (/^2 puri \+ halwa \+ cholay$/i.test(s)) return q === 1 ? `${urNum(2)} پوریاں، حلوہ اور چھولے` : `${urNum(q)} پلیٹ (2 پوریاں، حلوہ اور چھولے)`;
  if (!x) return en();
  let rest = x.unit, tail = '';
  const milk = rest.match(/^scoop \+ (\d+) ml milk$/i); if (milk) return `${urNum(q)} اسکوپ + ${urNum(q * milk[1])} ملی لیٹر دودھ`;
  const par = rest.match(/^(.*?)\s*\((\d+)\s*(ml|g)\)$/i); if (par) { rest = par[1]; tail = ` (${par[2]} ${UR_UNITS[par[3].toLowerCase()][0]})`; }
  const u = UR_UNITS[rest.toLowerCase()]; if (!u) return en();
  const n = nRound(q * x.n, 2);
  return `${urNum(n)} ${(n >= 2 && u[1]) || u[0]}${tail}`;
}
