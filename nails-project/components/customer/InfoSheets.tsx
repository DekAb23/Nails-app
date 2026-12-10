'use client';

import { Sheet, BUSINESS } from '@/components/customer/ui';

const UPDATED = 'דצמבר 2026';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5 first:mt-0">
      <h3 className="mb-1.5 text-[16px] font-bold text-stone-900">{title}</h3>
      <div className="space-y-2 text-[15px] leading-relaxed text-stone-600">{children}</div>
    </section>
  );
}

function ContactLines() {
  return (
    <ul className="space-y-1">
      <li>שם: {BUSINESS.owner}</li>
      <li>
        טלפון: <a href={`tel:${BUSINESS.phone}`} className="font-semibold text-champagne-ink underline underline-offset-4" dir="ltr">{BUSINESS.phoneDisplay}</a>
      </li>
      <li>
        וואטסאפ: <a href={BUSINESS.whatsapp} target="_blank" rel="noopener noreferrer" className="font-semibold text-champagne-ink underline underline-offset-4">שליחת הודעה</a>
      </li>
      <li>כתובת: {BUSINESS.address}</li>
    </ul>
  );
}

export function AccessibilitySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="הצהרת נגישות" subtitle={`עודכן לאחרונה: ${UPDATED}`} size="lg">
      <Section title="מחויבות לנגישות">
        <p>
          ב-{BUSINESS.name} אנו רואים חשיבות רבה במתן שירות שוויוני לכל הלקוחות, ופועלים כדי שאתר קביעת התורים יהיה
          נגיש ונוח לשימוש גם לאנשים עם מוגבלות.
        </p>
      </Section>
      <Section title="רמת הנגישות באתר">
        <p>
          האתר הותאם בהתאם לתקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות), התשע״ג-2013, ולהנחיות התקן
          הישראלי ת״י 5568 המבוסס על הנחיות WCAG 2.0 ברמה AA, ככל שהדבר ניתן.
        </p>
      </Section>
      <Section title="התאמות שבוצעו">
        <ul className="list-disc space-y-1 pr-5">
          <li>ניווט מלא באמצעות מקלדת, כולל בלוח השנה (חיצים) וסגירת חלונות במקש Esc.</li>
          <li>תמיכה בקוראי מסך: תוויות לכל הכפתורים, השדות והאייקונים, והודעות מערכת מוקראות.</li>
          <li>ניגודיות צבעים מספקת וטקסט בגודל קריא, עם אפשרות הגדלה בדפדפן ללא פגיעה בתוכן.</li>
          <li>אזורי לחיצה גדולים ונוחים במכשירי מגע.</li>
          <li>כיבוד הגדרת ״הפחתת תנועה״ במכשיר — האנימציות מבוטלות אוטומטית.</li>
          <li>שפה פשוטה, מבנה עקבי וסימון ברור של השלב הנוכחי בתהליך קביעת התור.</li>
        </ul>
      </Section>
      <Section title="הסדרי נגישות בבית העסק">
        <p>
          לפרטים על הסדרי הנגישות במקום ({BUSINESS.address}) ניתן לפנות אלינו מראש, ונשמח להתאים את ההגעה והשירות
          לצרכים שלך.
        </p>
      </Section>
      <Section title="נתקלת בבעיה?">
        <p>
          למרות מאמצינו, ייתכן שחלקים מסוימים באתר עדיין אינם נגישים במלואם. אם נתקלת בקושי, נשמח שתעדכני אותנו
          ונפעל לתקן בהקדם. ניתן גם לקבוע תור ישירות בטלפון או בוואטסאפ.
        </p>
        <p className="font-semibold text-stone-800">פרטי רכזת הנגישות:</p>
        <ContactLines />
      </Section>
    </Sheet>
  );
}

export function PrivacySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="מדיניות פרטיות" subtitle={`עודכן לאחרונה: ${UPDATED}`} size="lg">
      <Section title="כללי">
        <p>
          מדיניות זו מסבירה אילו פרטים נאספים באתר קביעת התורים של {BUSINESS.name}, לשם מה הם משמשים וכיצד הם נשמרים.
          השימוש באתר מהווה הסכמה למדיניות זו.
        </p>
      </Section>
      <Section title="אילו פרטים נאספים">
        <ul className="list-disc space-y-1 pr-5">
          <li>שם מלא ומספר טלפון נייד — לצורך קביעת התור ויצירת קשר.</li>
          <li>פרטי התור: הטיפול, התאריך והשעה.</li>
          <li>ביקורות שבחרת לפרסם (דירוג ותגובה). בביקורת מוצגים לציבור רק השם הפרטי והאות הראשונה של שם המשפחה.</li>
        </ul>
      </Section>
      <Section title="שימוש במידע">
        <ul className="list-disc space-y-1 pr-5">
          <li>ניהול התורים, אישורם ושליחת הודעות SMS: קוד אימות, אישור תור ותזכורת לפני התור.</li>
          <li>יצירת קשר במקרה של שינוי או ביטול.</li>
        </ul>
        <p>המידע לא יועבר לצד שלישי לצורכי שיווק, ולא יימכר.</p>
      </Section>
      <Section title="שמירה ואבטחה">
        <p>
          המידע נשמר בשרתים מאובטחים של ספקי ענן (אחסון ומסד נתונים), והודעות ה-SMS נשלחות באמצעות ספק הודעות.
          הספקים מקבלים רק את המידע הדרוש למתן השירות. הגישה לפרטי הלקוחות מוגבלת לבעלת העסק בלבד.
        </p>
      </Section>
      <Section title="עוגיות ואחסון מקומי">
        <p>
          לאחר אימות הטלפון נשמרת עוגייה מאובטחת לזמן מוגבל (24 שעות), כדי שלא תצטרכי לאמת שוב בכל פעולה. בנוסף נשמרים
          במכשיר שלך השם והטלפון כדי למלא אותם אוטומטית בפעם הבאה. האתר אינו משתמש בעוגיות פרסום או מעקב.
        </p>
      </Section>
      <Section title="הזכויות שלך">
        <p>
          ניתן לבקש לעיין במידע השמור עלייך, לתקן אותו או למחוק אותו, בהתאם לחוק הגנת הפרטיות, התשמ״א-1981. לפנייה:
        </p>
        <ContactLines />
      </Section>
    </Sheet>
  );
}
