import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class UsersService {
  constructor(private db: DatabaseService) {}

  private isBcryptHash(value: string) {
    return /^\$2[aby]\$\d{2}\$/.test(String(value || ''));
  }

  async findOne(email: string): Promise<any> {
    // Check if we're in mock mode
    if (this.db.isMockMode()) {
      const cleanEmail = email.trim().toLowerCase();
      const mockBranches = [
        {
          id: 1,
          name: 'Demo Şube',
          db_host: 'mock',
          db_port: 5432,
          db_name: 'mock',
          db_user: 'mock',
          db_password: 'mock',
          kasa_no: 1,
          closing_hour: 6,
        },
      ];
      if (cleanEmail === 'admin@example.com' || cleanEmail === 'demo@micrapor.com') {
        const hash = await bcrypt.hash('123456', 10);
        return {
          id: cleanEmail === 'admin@example.com' ? 'mock-admin-id' : 'mock-demo-id',
          email: cleanEmail,
          password: hash,
          selected_branch: 0,
          selected_branch_id: 1,
          branches: mockBranches,
          is_admin: true,
          allowed_reports: null,
          created_at: new Date().toISOString(),
        };
      }
      if (cleanEmail === 'selcuk.yilmaz@microvise.net') {
        const hash = await bcrypt.hash('123456', 10);
        return {
          id: 'mock-selcuk-id',
          email: cleanEmail,
          password: hash,
          selected_branch: 0,
          selected_branch_id: 1,
          branches: mockBranches,
          is_admin: true,
          allowed_reports: ['cash_report', 'open_orders'],
          created_at: new Date().toISOString(),
        };
      }
      return null;
    }

    const pool = this.db.getMainPool();
    const cleanEmail = email.trim().toLowerCase();

    const res = await pool.query(
      `
      SELECT *, 
             EXTRACT(DAY FROM (expiry_date - CURRENT_DATE))::INTEGER as days_left
      FROM users 
      WHERE LOWER(email) = $1
    `,
      [cleanEmail],
    );
    if (res.rows.length === 0) return null;

    const user = res.rows[0];

    // If allowed_reports is NULL, it means ALL allowed.
    // We don't need to change anything here because the frontend/mobile logic handles NULL as "All Allowed".
    // But if you want to be explicit, we can return a full list here.
    // However, keeping it NULL in DB is better for future updates (new reports automatically allowed).

    // Fetch assigned branches (+ branch_kasas — rapor filtresi icin)
    await this.db.ensureUserBranchAssignmentsSchema();
    const branchesRes = await pool.query(
      `SELECT b.*,
              COALESCE(
                json_agg(
                  json_build_object(
                    'kasa_no', k.kasa_no,
                    'name', NULLIF(BTRIM(k.kasa_name), '')
                  )
                  ORDER BY k.kasa_no
                ) FILTER (WHERE k.kasa_no IS NOT NULL),
                '[]'::json
              ) AS kasa_list,
              COALESCE(array_agg(k.kasa_no ORDER BY k.kasa_no)
                FILTER (WHERE k.kasa_no IS NOT NULL), '{}') AS kasalar
       FROM branches b
       JOIN user_branch_assignments uba ON uba.branch_id = b.id
       LEFT JOIN branch_kasas k ON k.branch_id = b.id
       WHERE uba.user_id = $1
       GROUP BY b.id
       ORDER BY MIN(uba.created_at) ASC, b.id ASC`,
      [user.id],
    );
    user.branches = branchesRes.rows;
    user.selected_branch_id =
      typeof user.selected_branch === 'number' &&
      user.selected_branch >= 0 &&
      user.selected_branch < user.branches.length
        ? user.branches[user.selected_branch]?.id
        : null;
    return user;
  }

  /**
   * JWT her istekte cagrilir — 29 sube cekmek ~1.5-2sn.
   * Sadece secili subeyi yukler; /auth/me ve login full findOne kullanir.
   */
  async findOneLite(email: string): Promise<any> {
    if (this.db.isMockMode()) {
      return this.findOne(email);
    }
    const pool = this.db.getMainPool();
    const cleanEmail = email.trim().toLowerCase();
    const res = await pool.query(
      `
      SELECT *,
             EXTRACT(DAY FROM (expiry_date - CURRENT_DATE))::INTEGER as days_left
      FROM users
      WHERE LOWER(email) = $1
    `,
      [cleanEmail],
    );
    if (res.rows.length === 0) return null;
    const user = res.rows[0];
    const idx = Math.max(0, Number(user.selected_branch) || 0);
    await this.db.ensureUserBranchAssignmentsSchema();
    const branchesRes = await pool.query(
      `SELECT b.*,
              COALESCE(
                json_agg(
                  json_build_object(
                    'kasa_no', k.kasa_no,
                    'name', NULLIF(BTRIM(k.kasa_name), '')
                  )
                  ORDER BY k.kasa_no
                ) FILTER (WHERE k.kasa_no IS NOT NULL),
                '[]'::json
              ) AS kasa_list,
              COALESCE(array_agg(k.kasa_no ORDER BY k.kasa_no)
                FILTER (WHERE k.kasa_no IS NOT NULL), '{}') AS kasalar
       FROM branches b
       JOIN user_branch_assignments uba ON uba.branch_id = b.id
       LEFT JOIN branch_kasas k ON k.branch_id = b.id
       WHERE uba.user_id = $1
       GROUP BY b.id
       ORDER BY MIN(uba.created_at) ASC, b.id ASC
       OFFSET $2 LIMIT 1`,
      [user.id, idx],
    );
    const branch = branchesRes.rows[0] || null;
    // resolveUserBranch branches[selected_branch] kullandigi icin tek elemanli dizi
    user.branches = branch ? [branch] : [];
    user.selected_branch = 0;
    user.selected_branch_id = branch?.id ?? null;
    user._auth_lite = true;
    return user;
  }

  async findByAppleId(appleId: string): Promise<any> {
    const id = String(appleId || '').trim();
    if (!id) return null;
    if (this.db.isMockMode()) return null;
    const pool = this.db.getMainPool();
    const res = await pool.query(
      `SELECT email FROM users WHERE apple_id = $1 LIMIT 1`,
      [id],
    );
    if (res.rows.length === 0) return null;
    return this.findOne(res.rows[0].email);
  }

  async linkAppleId(userId: string, appleId: string): Promise<void> {
    if (this.db.isMockMode()) return;
    const pool = this.db.getMainPool();
    await pool.query(
      `UPDATE users SET apple_id = $1 WHERE id = $2 AND (apple_id IS NULL OR apple_id = $1)`,
      [appleId, userId],
    );
  }

  async create(userData: any): Promise<any> {
    const pool = this.db.getMainPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const expiryDays = Number.isFinite(userData?.expiry_days)
        ? Number(userData.expiry_days)
        : 30;
      const expiryDate = new Date();
      expiryDate.setDate(expiryDate.getDate() + expiryDays);
      const isAdmin = !!userData?.is_admin;
      const allowedReports = userData.allowed_reports || null;

      const password = this.isBcryptHash(userData.password)
        ? userData.password
        : await bcrypt.hash(userData.password, 10);

      const userRes = await client.query(
        'INSERT INTO users (email, password, selected_branch, expiry_date, is_admin, allowed_reports) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
        [
          userData.email,
          password,
          0,
          expiryDate,
          isAdmin,
          allowedReports,
        ],
      );
      const user = userRes.rows[0];
      if (userData.apple_id) {
        await client.query(`UPDATE users SET apple_id = $1 WHERE id = $2`, [
          userData.apple_id,
          user.id,
        ]);
        user.apple_id = userData.apple_id;
      }

      if (userData.branches && userData.branches.length > 0) {
        for (const branch of userData.branches) {
          const rawClosing = (branch as any).closing_hour;
          const closingHour =
            typeof rawClosing === 'number'
              ? rawClosing
              : typeof rawClosing === 'string'
                ? parseInt(rawClosing, 10)
                : 6;
          const dbPort =
            typeof branch.db_port === 'number'
              ? branch.db_port
              : parseInt(String(branch.db_port || 5432), 10);
          const sourceRes = await client.query(
            `SELECT id
             FROM branches
             WHERE LOWER(TRIM(db_host)) = $1
               AND COALESCE(db_port, 5432) = $2
               AND LOWER(TRIM(db_name)) = $3
               AND LOWER(TRIM(db_user)) = $4
             ORDER BY id ASC
             LIMIT 1`,
            [
              String(branch.db_host || '').trim().toLowerCase(),
              Number.isFinite(dbPort) ? dbPort : 5432,
              String(branch.db_name || '').trim().toLowerCase(),
              String(branch.db_user || '').trim().toLowerCase(),
            ],
          );
          let branchId = sourceRes.rows?.[0]?.id;
          const isNewBranch = !branchId;
          if (isNewBranch) {
            const branchRes = await client.query(
              'INSERT INTO branches (user_id, name, db_host, db_port, db_name, db_user, db_password, kasa_no, closing_hour) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id',
              [
                user.id,
                branch.name,
                branch.db_host,
                Number.isFinite(dbPort) ? dbPort : 5432,
                branch.db_name,
                branch.db_user,
                branch.db_password,
                branch.kasa_no || 1,
                Number.isFinite(closingHour) ? closingHour : 6,
              ],
            );
            branchId = branchRes.rows?.[0]?.id;
          }
          const primaryKasa =
            typeof branch.kasa_no === 'number'
              ? branch.kasa_no
              : parseInt(String(branch.kasa_no || 1), 10);
          const kasalar = Array.from(
            new Set(
              [primaryKasa, ...(Array.isArray(branch.kasalar) ? branch.kasalar : [])]
                .map((kasa: any) =>
                  typeof kasa === 'number' ? kasa : parseInt(String(kasa), 10),
                )
                .filter((kasa: number) => Number.isFinite(kasa) && !isNaN(kasa)),
            ),
          );
          if (branchId) {
            await client.query(
              `INSERT INTO user_branch_assignments (user_id, branch_id)
               SELECT $1, $2
               WHERE NOT EXISTS (
                 SELECT 1
                 FROM user_branch_assignments
                 WHERE user_id = $1 AND branch_id = $2
               )`,
              [user.id, branchId],
            );
            for (const kasa of kasalar) {
              await client.query(
                `INSERT INTO branch_kasas (branch_id, kasa_no)
                 SELECT $1, $2
                 WHERE NOT EXISTS (
                   SELECT 1
                   FROM branch_kasas
                   WHERE branch_id = $1 AND kasa_no = $2
                 )`,
                [branchId, kasa],
              );
            }
          }
        }
      }

      await client.query('COMMIT');

      user.branches = userData.branches; // Return with branches
      return user;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  async updateSelectedBranch(userId: string, branchIndex: number) {
    const pool = this.db.getMainPool();
    await this.db.ensureUserBranchAssignmentsSchema();
    const idx = Math.max(0, Number(branchIndex) || 0);
    const branchRes = await pool.query(
      `SELECT b.id
       FROM branches b
       JOIN user_branch_assignments uba ON uba.branch_id = b.id
       WHERE uba.user_id = $1
       GROUP BY b.id
       ORDER BY MIN(uba.created_at) ASC, b.id ASC
       OFFSET $2 LIMIT 1`,
      [userId, idx],
    );
    const branchId = branchRes.rows[0]?.id ?? null;
    await pool.query('UPDATE users SET selected_branch = $1 WHERE id = $2', [
      idx,
      userId,
    ]);
    return branchId;
  }

  async findAll(): Promise<any[]> {
    // Check if we're in mock mode
    if (this.db.isMockMode()) {
      return [
        {
          id: 'mock-id-1',
          email: 'admin@example.com',
          selected_branch: 0,
          selected_branch_id: 1,
          is_admin: true,
          allowed_reports: null,
          created_at: new Date().toISOString(),
          days_left: 30,
          branches: [
            {
              id: 1,
              name: 'Demo Şube',
              db_host: 'mock',
              db_port: 5432,
              db_name: 'mock',
              db_user: 'mock',
              db_password: 'mock',
              kasa_no: 1,
              closing_hour: 6,
            },
          ],
        },
        {
          id: 'mock-id-2',
          email: 'selcuk.yilmaz@microvise.net',
          selected_branch: 0,
          is_admin: true,
          allowed_reports: ['cash_report', 'open_orders'],
          created_at: new Date().toISOString(),
          days_left: 30,
        },
      ];
    }

    const pool = this.db.getMainPool();
    const res = await pool.query(`
      SELECT *,
             EXTRACT(DAY FROM (expiry_date - CURRENT_DATE))::INTEGER as days_left
      FROM users
      ORDER BY created_at DESC
    `);
    return res.rows;
  }

  async update(userId: string, data: any): Promise<any> {
    const pool = this.db.getMainPool();
    const fields: string[] = [];
    const values: any[] = [];
    let idx = 1;
    if (data.email) {
      fields.push(`email = $${idx++}`);
      values.push(data.email);
    }
    if (typeof data.selected_branch === 'number') {
      fields.push(`selected_branch = $${idx++}`);
      values.push(data.selected_branch);
    }
    if (data.allowed_reports) {
      fields.push(`allowed_reports = $${idx++}`);
      values.push(data.allowed_reports);
    }
    if (data.expiry_date) {
      fields.push(`expiry_date = $${idx++}`);
      values.push(new Date(data.expiry_date));
    }
    if (typeof data.is_admin === 'boolean') {
      fields.push(`is_admin = $${idx++}`);
      values.push(!!data.is_admin);
    }
    if (fields.length === 0) {
      const res = await pool.query('SELECT * FROM users WHERE id = $1', [
        userId,
      ]);
      return res.rows[0];
    }
    values.push(userId);
    const res = await pool.query(
      `UPDATE users SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
      values,
    );
    return res.rows[0];
  }

  async updatePassword(userId: string, newPassword: string): Promise<void> {
    const pool = this.db.getMainPool();
    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password = $1 WHERE id = $2', [
      hash,
      userId,
    ]);
  }

  async upgradePlainPassword(userId: string, plainPassword: string): Promise<void> {
    await this.updatePassword(userId, plainPassword);
  }

  async remove(userId: string): Promise<void> {
    const pool = this.db.getMainPool();
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
  }

  async extendExpiry(userId: string, days: number): Promise<any> {
    const pool = this.db.getMainPool();
    const d = Number.isFinite(days) ? Number(days) : 30;
    const res = await pool.query(
      `UPDATE users 
       SET expiry_date = (CASE 
         WHEN expiry_date IS NULL OR expiry_date < CURRENT_DATE 
         THEN CURRENT_DATE 
         ELSE expiry_date 
       END) + ($1::int || ' days')::interval
       WHERE id = $2
       RETURNING *`,
      [d, userId],
    );
    return res.rows[0];
  }

  async checkConnection(): Promise<any> {
    try {
      const pool = this.db.getMainPool();
      const client = await pool.connect();

      // Check DB connection
      const timeRes = await client.query('SELECT NOW() as now');

      // Check User
      const userRes = await client.query(
        "SELECT id, email FROM users WHERE email = 'selcuk.yilmaz@microvise.net'",
      );

      client.release();

      return {
        status: 'ok',
        db_time: timeRes.rows[0].now,
        user_found: userRes.rows.length > 0,
        user: userRes.rows[0] || null,
        env_host: process.env.DB_HOST, // Show which host is being used
        env_ssl: process.env.DB_SSL,
      };
    } catch (error) {
      return {
        status: 'error',
        message: error.message,
        stack: error.stack,
        env_host: process.env.DB_HOST,
      };
    }
  }
}
