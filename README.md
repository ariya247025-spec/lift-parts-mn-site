# LIFT PARTS MN

Анхны `worker/index.js`, `reserve_requests` хүснэгт, хуучин API, `site-assets/` дизайн дээр үргэлжлүүлсэн хувилбар.

## Локал ажиллуулах (Node 20+)
```
npm install
cp .env.example .dev.vars     # DEMO_MODE=true байна
npm run build && npm run db:local && npm run seed:local
npm run dev                   # http://localhost:8787
```
Админ: `.dev.vars` доторх `ADMIN_PHONES` дугаараар нэвтэрнэ. Инженерийг админ “Инженерүүд” цэснээс нэмнэ.

Шалгалт: `npm run check` (lint, build, бүх туршилт).

## Бүтэц
| Файл | Үүрэг |
|---|---|
| `worker/index.js` | Зам, эрхийн шалгалт, давхар хүсэлтийн хамгаалалт |
| `worker/auth.js`, `payments.js` | OTP, session; QPay ба демо төлбөр |
| `worker/customer.js`, `staff.js` | Харилцагч; админ ба инженер |
| `worker/registry.js` | Лифтний нэгдсэн сан, CSV оруулах, татах |
| `worker/research.js` | Нэргүй зан төлөвийн судалгаа |
| `worker/team.js` | Байрны баг (үүргийн ялгаагүй): дуудлага, сэлбэгийн хүсэлт |
| `worker/orgs.js` | Баримт авсан СӨХ-өөр хэрэглэгчийн хамаарал |
| `worker/masters.js`, `site-assets/portal-masters.js` | Лифт засдаг хүмүүсийг олох бүртгэл, залгах жагсаалт |
| `worker/bank.js`, `site-assets/portal-bank.js` | Дансаар, нэхэмжлэлээр төлөх; мөнгө орсныг админ баталгаажуулна |
| `worker/legacy.js` | Өмнөх `/api/reserves` API хэвээр |
| `drizzle/0001_customer_portal.sql` | Зөвхөн шинэ хүснэгт нэмнэ |
| `site-assets/portal*` | Дэлгэц |

## Нийтлэхээс өмнө
1. Эх төслийн `.openai/hosting.json`-г энд хуулна. Энэ файл ирээгүй тул зохиогоогүй.
2. `drizzle/meta/_journal.json`: эх төслийн 0000-ийн бичлэгийг хадгалж, 0001–0009-ийн бичлэгийг нэмнэ. Энд 0000-ийн `when` утга таамаг (0).
3. Өгөгдлийн сангаа нөөцөлж, 0001–0009 migration-г дарааллаар нь хийнэ. `reserve_requests`-д хүрэхгүй.
4. Нууц утгуудыг тохируулна: [docs/integrations.md](docs/integrations.md). Production-д `DEMO_MODE=false`.
5. `seed/demo.sql`-г production-д бүү ажиллуул. Бараагаа админ каталогоос оруулна.
6. Гэрээний эх загвар төсөл хэлбэртэй. Хуульчаар хянуулж, админ тохиргооноос солино.

## Урьдчилан үзэх
`npm run preview` нь серверийн жинхэнэ кодыг хөтөч дотор ажиллуулах `dist-preview/`-г үүсгэнэ. Жишээ өгөгдөлтэй, сайт руу нийтлэхгүй.

## Яаралтай дуудлагын дүрэм

Хүчинтэй гэрээтэй харилцагч урьдчилгаагүй, шууд дуудна. Гэрээгүй бол урьдчилгаа төлсний дараа дуудлага админд очно. Шалгалтыг сервер `contracts.status='valid'`-аар хийнэ. Админ “Гэрээ дуусгах” үйлдлээр эрхийг хаана.
