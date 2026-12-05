import { withDbQuota } from '@/lib/kc-security'
import { NextResponse } from 'next/server'
import { Pool } from 'pg'
import { deleteVisitors, VISITOR_EMAIL_DOMAIN } from '@/lib/visitor'
import { syncPurgeVisitorsToApp } from '@/lib/mf-sync'
import { requireAdmin } from '@/lib/kc-security'

// [Claude Code 27.10.2026, לפי הנחיית המשתמש] כפתור "איפוס משתמשים" בטבלת המשתמשים: מוחק רשומות אורח (visitor, בלי סיסמה)
// שהדף שלהן כבר לא פעיל - בלי סימן חיים יותר מ-20 דקות (אורח פעיל שולח סימן חיים כל 15 דקות)

const pool = new Pool({ connectionString: process.env.DATABASE_URL })

async function POST_handler(req: Request) {
  // [22.11.2026] פעולת ניהול - רק מנהל המערכת (lib/kc-security.ts). אחרת נחסם ונרשם ב"חשד לפריצה"
  const denied = await requireAdmin(req, 'מחיקת אורחים'); if (denied) return denied
  try {
    const old = await pool.query(
      `SELECT id FROM users WHERE email LIKE $1 AND password_hash IS NULL AND COALESCE(last_login_at, created_at) < now() - interval '20 minutes'`,
      ['%' + VISITOR_EMAIL_DOMAIN]
    )
    const ids: number[] = old.rows.map(r => r.id)
    await deleteVisitors(ids)
    // [05.12.2026 אביגדור] גם רשומות אורח שנשארו באפליקציה בלבד (יתומות) נמחקות שם: נשלחת רשימת האורחים שעדיין קיימים כאן
    const left = await pool.query(`SELECT id FROM users WHERE email LIKE $1 AND password_hash IS NULL`, ['%' + VISITOR_EMAIL_DOMAIN])
    const app = await syncPurgeVisitorsToApp(left.rows.map(r => r.id))
    return NextResponse.json({ ok: true, deleted: ids, appPurge: app.ok })
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 })
  }
}

// [24.11.2026] מסד מושהה בגלל המכסה (53000) -> הודעת תחזוקה ללקוח בכל פעולה (lib/kc-security.ts withDbQuota)
export const POST = withDbQuota(POST_handler)
