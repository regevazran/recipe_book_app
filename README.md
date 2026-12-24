# Recipe Book

אפליקציית מתכונים משפחתית, בעברית וב־RTL, עם תמיכה עתידית בתוכן מתכונים בעברית ובאנגלית. מנהל: `regev`. מאגר קיים: https://github.com/regevazran/recipe_book_app

## מצב המימוש

שלב חיבור Dropbox בלבד: מסך הפעלת גישה, כלי הגדרה מקומי, תצורה מוצפנת, שמירת קוד משפחתי ב־IndexedDB, ושכבת API עם בדיקת קובץ ניסיון. זה עדיין אינו ספר מתכונים עובד. לפי שער הבדיקה בסעיפים 7.1 ו־14 באפיון, יש לבדוק חידוש הרשאה ופעולות קובץ בדפדפן מקומי וב־Pages לפני בניית חשבונות ומתכונים. PWA, עבודה ללא אינטרנט, מסכי המתכונים והניהול עדיין לא מומשו.

## הרצה והגדרה

1. מתיקיית הפרויקט הריצו `python -m http.server 8000 --bind 127.0.0.1` ופתחו http://localhost:8000. במק הנוכחי אפשר להשתמש ב־`/opt/anaconda3/bin/python -m http.server 8000 --bind 127.0.0.1` אם Python של המערכת לא עובד.
2. ב־[Dropbox App Console](https://www.dropbox.com/developers/apps) צרו אפליקציה: Scoped access → App folder. בחרו שם זמין; אין צורך בחשבון Dropbox נוסף.
3. בלשונית Permissions אפשרו `files.metadata.read`, `files.content.read`, `files.content.write` ולחצו Submit. בלשונית Settings אפשרו public clients / PKCE אם מופיעה האפשרות, והוסיפו בדיוק את Redirect URI הבא: `http://localhost:8000/tools/get-refresh-token.html`.
4. פתחו http://localhost:8000/tools/get-refresh-token.html, הזינו App key ציבורי ואשרו גישה לחשבון. אין צורך ב־App secret. הכלי בודק חידוש הרשאה ללא secret, ואז מציג קישור וקוד משפחתי פרטי ומאפשר הורדת `config.js` המכיל רק הרשאה מוצפנת והגדרות ציבוריות.
5. שמרו את `config.js` בשורש הפרויקט ואת הקוד הפרטי במקום בטוח. הקוד הפרטי אינו נשמר בכלי ההגדרה; הוא יאבד בסגירתו. אין לשלוח את הקוד/הקישור לצ'אט או להעלות אותם ל־GitHub.
6. חזרו לכתובת המקומית, הזינו את הקוד ולחצו על בדיקת העלאה, הורדה ומחיקה. הבדיקה משתמשת רק בקובץ חדש עם UUID בתיקיית `_connection-tests`; תיקיית הבדיקה הריקה יכולה להישאר. כשל רשת לאחר העלאה עלול להשאיר קובץ בדיקה.

## פריסה ראשונית

במאגר הקיים הגדירו Settings → Pages → Source: GitHub Actions. הוסיפו ב־Settings → Secrets and variables → Actions → Variables את `DROPBOX_APP_KEY`, `DROPBOX_TOKEN_ENVELOPE` (אובייקט JSON מוצפן מתוך config.js) ו־`ADMIN_USERNAME` (`regev`). אין להוסיף refresh token או קוד משפחתי.

ה־workflow אורז רשימה מפורשת של קבצי האתר ומפיק `config.js`. הוא אינו מפרסם tools, תיעוד או קבצים מקומיים. Push ל־main או הפעלה ידנית יפרסמו ל־https://regevazran.github.io/recipe_book_app/. אין service worker בשלב החיבור ולכן אין עדיין מטמון offline או מנגנון גרסאות PWA. בדקו גם שם קישור/קוד ובדיקת קובץ. לאחר השלמת יתר המימוש יש לרשום את `regev` לפני הפצת קוד למשפחה.

## מודל האמון

הכתובת הציבורית לבדה אינה מספקת הרשאת Dropbox שימושית. כל מי שמחזיק בקוד המשפחתי או במכשיר מופעל יכול להפיק את ההרשאה המשותפת ולגשת לכל נתוני App folder. חשבונות, סיסמאות ומסך מנהל יהיו הפרדה בממשק בלבד, לא גבול הרשאה. התחילו במתכוני ניסיון לא רגישים ואל תשתמשו בסיסמה משירות אחר.

הקוד המשפחתי נשמר בכוונה ב־IndexedDB; tokens גלויים נשמרים בזיכרון בלבד. פרויקטים ב־GitHub Pages באותו hostname חולקים origin, ולכן אין לארח שם קוד לא מהימן. „שכחת הגישה” מוחקת את הקוד המקומי ואת ההרשאה בזיכרון. במקרה דליפה יש לבטל את הרשאת Dropbox, לבצע שוב את ההגדרה ליצירת הרשאה וקוד חדשים, לפרוס תצורה חדשה ולהפיץ את הקוד מחדש; אין למחוק את נתוני App folder. מחיקת משתמש לבדה לא מבטלת גישה משפחתית.

## בדיקות והמשך

ראו [רשימת בדיקות ידניות](./tools/ACCEPTANCE.md). הבדיקות הראשונות מיועדות למקבוק ולאייפון. בדיקות יחידה מקומיות עם תגובות רשת מדומות אינן מאמתות CORS או הרשאה אמיתית. אם חידוש הרשאה בדפדפן אינו עובד — עוצרים, ללא backend וללא פרסום tokens גלויים.

מקורות: [Dropbox OAuth](https://developers.dropbox.com/oauth-guide), [רענון PKCE ללא secret — תשובת Dropbox](https://community.dropbox.com/en/discussion/584036/using-refresh-token-without-client-secret/p1), [HTTP API](https://www.dropbox.com/developers/documentation/http/documentation).
