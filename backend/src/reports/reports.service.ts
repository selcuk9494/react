import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { CacheService } from '../cache/cache.service';
import { format } from 'date-fns';

@Injectable()
export class ReportsService {
  constructor(
    private db: DatabaseService,
    private cache: CacheService,
  ) {}

  private getTurkeyTime() {
    const now = new Date();
    const turkeyOffset = 3 * 60;
    const utcOffset = now.getTimezoneOffset();
    return new Date(now.getTime() + (utcOffset + turkeyOffset) * 60000);
  }

  private getTurkeyTimeComponents() {
    const now = new Date();
    const turkeyOffset = 3 * 60;
    const utcOffset = now.getTimezoneOffset();
    const turkeyTime = new Date(
      now.getTime() + (utcOffset + turkeyOffset) * 60000,
    );

    return {
      year: turkeyTime.getUTCFullYear(),
      month: turkeyTime.getUTCMonth(),
      day: turkeyTime.getUTCDate(),
      hour: turkeyTime.getUTCHours(),
      minute: turkeyTime.getUTCMinutes(),
      turkeyTime,
    };
  }

  private getBusinessDayDate(
    closingHour: number,
    which: 'today' | 'yesterday' = 'today',
  ) {
    const { year, month, day, hour } = this.getTurkeyTimeComponents();
    const safeClosing = Number.isFinite(closingHour)
      ? Math.min(23, Math.max(0, Math.floor(closingHour)))
      : 6;
    const base = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
    const biz =
      hour < safeClosing
        ? new Date(base.getTime() - 24 * 60 * 60 * 1000)
        : base;
    const d =
      which === 'yesterday'
        ? new Date(biz.getTime() - 24 * 60 * 60 * 1000)
        : biz;
    return format(d, 'yyyy-MM-dd');
  }

  private getDateRange(
    period: string,
    closingHour: number,
    startDate?: string,
    endDate?: string,
  ) {
    const { year, month, day, hour, minute, turkeyTime } =
      this.getTurkeyTimeComponents();
    const safeClosing = Number.isFinite(closingHour)
      ? Math.min(23, Math.max(0, Math.floor(closingHour)))
      : 6;

    let start: Date;
    let end: Date;

    // Şu anki Türkiye saatini dakika cinsinden hesapla
    const currentTurkeyHourMinutes = hour * 60 + minute;
    const closingHourMinutes = safeClosing * 60;

    // Bugünkü kapanış saatini gün sınırı olarak hesapla (takvim esaslı)
    const todayClosingUTC = Date.UTC(year, month, day, safeClosing, 0, 0, 0);
    const todayClosing = new Date(todayClosingUTC);

    console.log(`[getDateRange] period=${period}, closingHour=${safeClosing}`);
    console.log(
      `[getDateRange] Turkey time: ${year}-${month + 1}-${day} ${hour}:${minute}`,
    );
    console.log(
      `[getDateRange] currentTurkeyHourMinutes=${currentTurkeyHourMinutes}, closingHourMinutes=${closingHourMinutes}`,
    );

    if (period === 'today') {
      // Takvim esaslı: bugünün başlangıcı ve bugünün sonu
      const todayStartUTC = Date.UTC(year, month, day, 0, 0, 0, 0);
      const todayEndUTC = Date.UTC(year, month, day, 23, 59, 59, 999);
      start = new Date(todayStartUTC);
      end = new Date(todayEndUTC);
    } else if (period === 'yesterday') {
      // Takvim esaslı: dünün başlangıcı ve dünün sonu
      const yDate = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
      yDate.setUTCDate(yDate.getUTCDate() - 1);
      const yYear = yDate.getUTCFullYear();
      const yMonth = yDate.getUTCMonth();
      const yDay = yDate.getUTCDate();
      start = new Date(Date.UTC(yYear, yMonth, yDay, 0, 0, 0, 0));
      end = new Date(Date.UTC(yYear, yMonth, yDay, 23, 59, 59, 999));
    } else if (period === 'week') {
      // Türkiye saatinde haftanın başını bul (Pazartesi)
      const dayOfWeek = turkeyTime.getUTCDay(); // 0 = Pazar
      const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      const weekStartUTC = Date.UTC(year, month, day - daysToMonday, 0, 0, 0, 0);
      start = new Date(weekStartUTC);
      // Bugünün sonuna kadar (takvim esaslı)
      const todayEndUTC = Date.UTC(year, month, day, 23, 59, 59, 999);
      end = new Date(todayEndUTC);
    } else if (period === 'last7days') {
      const startDayUTC = Date.UTC(year, month, day - 6, 0, 0, 0, 0);
      start = new Date(startDayUTC);
      const todayEndUTC = Date.UTC(year, month, day, 23, 59, 59, 999);
      end = new Date(todayEndUTC);
    } else if (period === 'month') {
      const monthStartUTC = Date.UTC(year, month, 1, 0, 0, 0, 0);
      start = new Date(monthStartUTC);
      const todayEndUTC = Date.UTC(year, month, day, 23, 59, 59, 999);
      end = new Date(todayEndUTC);
    } else if (period === 'lastmonth') {
      const lastMonthYear = month === 0 ? year - 1 : year;
      const lastMonth = month === 0 ? 11 : month - 1;
      const lastDayOfLastMonth = new Date(
        Date.UTC(year, month, 0),
      ).getUTCDate();
      const lastMonthStartUTC = Date.UTC(lastMonthYear, lastMonth, 1, 0, 0, 0, 0);
      start = new Date(lastMonthStartUTC);
      const lastMonthEndUTC = Date.UTC(
        lastMonthYear,
        lastMonth,
        lastDayOfLastMonth,
        23,
        59,
        59,
        999,
      );
      end = new Date(lastMonthEndUTC);
    } else if (period === 'custom' && startDate && endDate) {
      const [sYear, sMonth, sDay] = startDate.split('-').map(Number);
      const [eYear, eMonth, eDay] = endDate.split('-').map(Number);
      start = new Date(Date.UTC(sYear, sMonth - 1, sDay, 0, 0, 0, 0));
      end = new Date(Date.UTC(eYear, eMonth - 1, eDay, 23, 59, 59, 999));
    } else {
      // Default: bugün
      const todayStartUTC = Date.UTC(year, month, day, 0, 0, 0, 0);
      start = new Date(todayStartUTC);
      const todayEndUTC = Date.UTC(year, month, day, 23, 59, 59, 999);
      end = new Date(todayEndUTC);
    }

    console.log(
      `[getDateRange] Result: start=${start.toISOString()}, end=${end.toISOString()}`,
    );

    return { start, end };
  }

  // Mock function to decrypt password (replace with actual decryption if needed)
  private decryptPassword(encrypted: string): string {
    return encrypted;
  }

  private quoteIdent(name: string) {
    return `"${String(name).replace(/"/g, '""')}"`;
  }

  private async pickExistingColumn(pool: any, table: string, columns: string[]) {
    const found = await this.pickExistingColumns(pool, table, columns);
    return found[0] || null;
  }

  private async pickExistingColumns(
    pool: any,
    table: string,
    columns: string[],
  ) {
    const rows = await this.db.executeQuery(
      pool,
      `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = $1
        AND lower(column_name) = ANY($2::text[])
      ORDER BY array_position($2::text[], lower(column_name))
    `,
      [table, columns.map((c) => c.toLowerCase())],
    );
    return (rows || [])
      .map((row: any) => String(row?.column_name || ''))
      .filter(Boolean);
  }

  private customerTextExpr(alias: string, column: string | null) {
    return column
      ? `NULLIF(BTRIM(CAST(${alias}.${this.quoteIdent(column)} AS text)), '')`
      : 'NULL::text';
  }

  private async getCustomerExtraSelects(pool: any, alias = 'm') {
    try {
      const [phoneCol, primaryAddressCols, noteCol, structuredCols] =
        await Promise.all([
          this.pickExistingColumn(pool, 'ads_musteri', [
            'telefon',
            'tel',
            'phone',
            'gsm',
            'cep',
            'ceptel',
            'cep_tel',
            'mobile',
            'telefon1',
            'tel1',
          ]),
          this.pickExistingColumns(pool, 'ads_musteri', [
            'adres1',
            'adres',
            'address',
            'adres_1',
            'adr1',
            'acik_adres',
            'musteri_adres',
            'full_address',
            'adres2',
            'adres3',
          ]),
          this.pickExistingColumn(pool, 'ads_musteri', [
            'adres_aciklama',
            'adresaciklama',
            'tarif',
            'teslimat_notu',
          ]),
          this.pickExistingColumns(pool, 'ads_musteri', [
            'cadde',
            'sokak',
            'mahalle',
            'semt',
            'sehir',
          ]),
        ]);

      const primaryAddress = primaryAddressCols.length
        ? `COALESCE(${primaryAddressCols
            .map((column) => this.customerTextExpr(alias, column))
            .join(', ')})`
        : 'NULL::text';
      const structuredAddress = structuredCols.length
        ? `NULLIF(BTRIM(CONCAT_WS(' ', ${structuredCols
            .map((column) => this.customerTextExpr(alias, column))
            .join(', ')})), '')`
        : 'NULL::text';

      return {
        phone: this.customerTextExpr(alias, phoneCol),
        address: `COALESCE(${primaryAddress}, ${structuredAddress}, ${this.customerTextExpr(alias, noteCol)})`,
      };
    } catch {
      return {
        phone: 'NULL::text',
        address: 'NULL::text',
      };
    }
  }

  private async customerJoinOnMustid(
    pool: any,
    mustidExpr: string,
    alias = 'm',
  ) {
    const hasMustid = await this.hasColumn(pool, 'ads_musteri', 'mustid');
    const hasId = await this.hasColumn(pool, 'ads_musteri', 'id');
    const conds: string[] = [];
    if (hasMustid) {
      conds.push(
        `CAST(mx.mustid AS TEXT) = CAST(${mustidExpr} AS TEXT)`,
      );
    }
    if (hasId) {
      conds.push(`CAST(mx.id AS TEXT) = CAST(${mustidExpr} AS TEXT)`);
    }
    if (!conds.length) {
      return `LEFT JOIN ads_musteri ${alias} ON FALSE`;
    }
    const orderSql = hasMustid
      ? `CASE WHEN CAST(mx.mustid AS TEXT) = CAST(${mustidExpr} AS TEXT) THEN 0 ELSE 1 END`
      : '1';
    return `
      LEFT JOIN LATERAL (
        SELECT mx.*
        FROM ads_musteri mx
        WHERE ${conds.join('\n           OR ')}
        ORDER BY ${orderSql}
        LIMIT 1
      ) ${alias} ON TRUE
    `;
  }

  private async getCountryLookupSql(
    pool: any,
    orderAlias = 'o',
    countryAlias = 'c',
  ) {
    try {
      const columns = await this.db.executeQuery(
        pool,
        `
          SELECT table_schema, table_name, column_name, data_type
          FROM information_schema.columns
          WHERE lower(table_name) = 'country'
            AND table_schema NOT IN ('pg_catalog', 'information_schema')
          ORDER BY
            CASE WHEN table_schema = current_schema() THEN 0 ELSE 1 END,
            ordinal_position
        `,
        [],
      );
      if (!columns?.length) return { join: '', name: 'NULL::text' };

      const schemaName = String(columns[0].table_schema);
      const tableName = String(columns[0].table_name);
      const sameTableColumns = columns.filter(
        (column: any) =>
          String(column.table_schema) === schemaName &&
          String(column.table_name) === tableName,
      );
      const normalize = (value: unknown) =>
        String(value || '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
      const findColumn = (names: string[]) => {
        const normalizedNames = names.map(normalize);
        return sameTableColumns.find((column: any) =>
          normalizedNames.includes(normalize(column.column_name)),
        )?.column_name;
      };
      const codeCol = findColumn([
        'countrycode', 'country', 'code', 'cno', 'countryid', 'countryno',
        'sirano', 'sira_no', 'id', 'no', 'ulkekodu', 'kod', 'recno',
      ]);
      const preferredNameCol = findColumn([
        'countryname', 'cname', 'nationality', 'nationalityname', 'nation',
        'uyruk', 'milliyet', 'name', 'adi', 'ulke', 'ulkeadi', 'tanim',
        'description', 'ack1',
      ]);
      const fallbackNameCol = sameTableColumns.find(
        (column: any) =>
          String(column.column_name) !== String(codeCol) &&
          ['character varying', 'character', 'text'].includes(
            String(column.data_type),
          ),
      )?.column_name;
      const nameCol = preferredNameCol || fallbackNameCol;

      if (!codeCol || !nameCol) {
        return { join: '', name: 'NULL::text' };
      }

      return {
        join: `LEFT JOIN ${this.quoteIdent(schemaName)}.${this.quoteIdent(tableName)} ${countryAlias} ON CAST(${countryAlias}.${this.quoteIdent(codeCol)} AS text) = CAST(${orderAlias}.country_code AS text)`,
        name: `NULLIF(TRIM(CAST(${countryAlias}.${this.quoteIdent(nameCol)} AS text)), '')`,
      };
    } catch {
      return { join: '', name: 'NULL::text' };
    }
  }

  private resolveSelectedBranch(user: any) {
    const branchIndex = user?.selected_branch || 0;
    if (user?.selected_branch_id && Array.isArray(user?.branches)) {
      return (
        user.branches.find(
          (b: any) => String(b?.id) === String(user.selected_branch_id),
        ) || user.branches[branchIndex]
      );
    }
    return user?.branches?.[branchIndex] || null;
  }

  /** UI'dan gelen branch_id (şube geçişi JWT'den önce gelebilir). */
  private async resolveBusinessesBranch(user: any, branchId?: number) {
    const requested = Number(branchId);
    if (Number.isFinite(requested) && requested > 0) {
      const fromList = Array.isArray(user?.branches)
        ? user.branches.find((b: any) => String(b?.id) === String(requested))
        : null;
      if (fromList?.id) return fromList;
      if (user?.id) {
        const pool = this.db.getMainPool();
        await this.db.ensureUserBranchAssignmentsSchema();
        const rows = await this.db.executeQuery(
          pool,
          `SELECT b.id, b.name
           FROM branches b
           JOIN user_branch_assignments uba ON uba.branch_id = b.id
           WHERE uba.user_id = $1 AND b.id = $2
           LIMIT 1`,
          [user.id, requested],
        );
        if (rows?.[0]?.id) return rows[0];
      }
      if (user?.is_admin) return { id: requested };
    }
    return this.resolveSelectedBranch(user);
  }

  /** Şube işletmeleri + ürün grubu bağları (ortak). */
  async getBranchBusinesses(user: any, branchId?: number) {
    const branch = await this.resolveBusinessesBranch(user, branchId);
    if (!branch?.id) return { businesses: [] as any[] };
    await this.db.ensureBranchBusinessesSchema();
    const pool = this.db.getMainPool();
    const bizRows = await this.db.executeQuery(
      pool,
      `SELECT id, name, sort_order
       FROM branch_businesses
       WHERE branch_id = $1
       ORDER BY sort_order ASC, id ASC`,
      [branch.id],
    );
    const groupRows = await this.db.executeQuery(
      pool,
      `SELECT business_id, group_id
       FROM branch_business_groups
       WHERE branch_id = $1
       ORDER BY group_id ASC`,
      [branch.id],
    );
    const byBiz = new Map<number, number[]>();
    for (const r of groupRows) {
      const bid = Number(r.business_id);
      const gid = Number(r.group_id);
      if (!Number.isFinite(bid) || !Number.isFinite(gid)) continue;
      const list = byBiz.get(bid) || [];
      list.push(gid);
      byBiz.set(bid, list);
    }
    const businesses = (bizRows || []).map((b: any, idx: number) => ({
      id: Number(b.id),
      name: String(b.name || '').trim(),
      sort_order:
        typeof b.sort_order === 'number' ? b.sort_order : Number(b.sort_order) || idx,
      group_ids: byBiz.get(Number(b.id)) || [],
    }));
    return { businesses };
  }

  async saveBranchBusinesses(
    user: any,
    body: {
      branch_id?: number;
      businesses?: Array<{
        id?: number;
        name?: string;
        group_ids?: number[];
      }>;
    },
  ) {
    const branch = await this.resolveBusinessesBranch(
      user,
      body?.branch_id != null ? Number(body.branch_id) : undefined,
    );
    if (!branch?.id) return { ok: false, error: 'branch_required' };
    await this.db.ensureBranchBusinessesSchema();
    const pool = this.db.getMainPool();
    const incoming = Array.isArray(body?.businesses) ? body.businesses : [];

    // Temiz kaydet: grup bağlarını ve işletmeleri yeniden yaz
    await this.db.executeQuery(
      pool,
      'DELETE FROM branch_business_groups WHERE branch_id = $1',
      [branch.id],
    );
    await this.db.executeQuery(
      pool,
      'DELETE FROM branch_businesses WHERE branch_id = $1',
      [branch.id],
    );

    let order = 0;
    for (const item of incoming) {
      const name = String(item?.name || '').trim().slice(0, 120);
      if (!name) continue;
      const inserted = await this.db.executeQuery(
        pool,
        `INSERT INTO branch_businesses (branch_id, name, sort_order)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [branch.id, name, order++],
      );
      const businessId = Number(inserted?.[0]?.id);
      if (!Number.isFinite(businessId)) continue;

      const groupIds = Array.from(
        new Set(
          (Array.isArray(item?.group_ids) ? item.group_ids : [])
            .map((n) => Number(n))
            .filter((n) => Number.isFinite(n)),
        ),
      );
      for (const groupId of groupIds) {
        await this.db.executeQuery(
          pool,
          `INSERT INTO branch_business_groups (branch_id, business_id, group_id)
           VALUES ($1, $2, $3)
           ON CONFLICT (branch_id, business_id, group_id) DO NOTHING`,
          [branch.id, businessId, groupId],
        );
      }
    }

    return this.getBranchBusinesses(user);
  }

  /** Rapor UI kasa filtresi — expand yok, hizli. */
  async getBranchKasaList(user: any, branchId?: number) {
    const requested = Number(branchId);
    if (Number.isFinite(requested) && requested > 0) {
      const assigned = await this.loadAssignedBranch(
        String(user?.id || ''),
        requested,
      );
      if (assigned) {
        user = {
          ...user,
          selected_branch: 0,
          selected_branch_id: assigned.id,
          branches: [assigned],
        };
      }
    }
    const branchIndex = user.selected_branch || 0;
    const branch =
      user?.selected_branch_id && Array.isArray(user?.branches)
        ? user.branches.find(
            (b: any) => String(b?.id) === String(user.selected_branch_id),
          ) || user.branches[branchIndex]
        : user.branches?.[branchIndex];
    if (!branch) return { kasas: [] as number[], kasa_list: [] as any[] };

    const nameByNo = new Map<number, string | null>();
    const remember = (no: any, name?: any) => {
      const n = Number(no);
      if (!Number.isFinite(n) || n <= 0) return;
      const nm =
        name != null && String(name).trim()
          ? String(name).trim().slice(0, 100)
          : null;
      if (!nameByNo.has(n)) nameByNo.set(n, nm);
      else if (nm) nameByNo.set(n, nm);
    };

    remember(branch.kasa_no);

    let listRaw = branch.kasa_list;
    if (typeof listRaw === 'string') {
      try {
        listRaw = JSON.parse(listRaw);
      } catch {
        listRaw = [];
      }
    }
    if (Array.isArray(listRaw) && listRaw.length > 0) {
      for (const item of listRaw) {
        if (item != null && typeof item === 'object') {
          remember(item.kasa_no ?? item.no, item.name ?? item.kasa_name);
        } else {
          remember(item);
        }
      }
    } else if (Array.isArray(branch.kasalar) && branch.kasalar.length > 0) {
      for (const k of branch.kasalar) remember(k);
    }

    if (branch.id) {
      try {
        const mainPool = this.db.getMainPool();
        const rows = await this.db.executeQuery(
          mainPool,
          `SELECT kasa_no, kasa_name
           FROM branch_kasas
           WHERE branch_id = $1
           ORDER BY kasa_no`,
          [branch.id],
        );
        for (const r of rows) {
          remember(r.kasa_no, r.kasa_name);
        }
      } catch {}
    }

    const kasa_list = Array.from(nameByNo.entries())
      .map(([kasa_no, name]) => ({ kasa_no, name }))
      .sort((a, b) => a.kasa_no - b.kasa_no);
    return {
      kasas: kasa_list.map((e) => e.kasa_no),
      kasa_list,
    };
  }

  /** Kasa isimleri — şube ortak, tüm kullanıcılar görür. */
  async saveBranchKasaNames(
    user: any,
    body: {
      branch_id?: number;
      kasa_list?: Array<{ kasa_no?: number; name?: string | null }>;
    },
  ) {
    let branch = this.resolveSelectedBranch(user);
    const requested = Number(body?.branch_id);
    if (Number.isFinite(requested) && requested > 0) {
      const assigned = await this.loadAssignedBranch(
        String(user?.id || ''),
        requested,
      );
      if (assigned) branch = assigned;
    }
    if (!branch?.id) return { ok: false, error: 'branch_required' };
    const pool = this.db.getMainPool();
    const items = Array.isArray(body?.kasa_list) ? body.kasa_list : [];

    for (const item of items) {
      const kasaNo = Number(item?.kasa_no);
      if (!Number.isFinite(kasaNo) || kasaNo <= 0) continue;
      const name =
        item?.name != null && String(item.name).trim()
          ? String(item.name).trim().slice(0, 100)
          : null;

      const updated = await this.db.executeQuery(
        pool,
        `UPDATE branch_kasas
         SET kasa_name = $3
         WHERE branch_id = $1 AND kasa_no = $2
         RETURNING id`,
        [branch.id, kasaNo, name],
      );
      if (!updated?.length) {
        await this.db.executeQuery(
          pool,
          `INSERT INTO branch_kasas (branch_id, kasa_no, kasa_name)
           VALUES ($1, $2, $3)`,
          [branch.id, kasaNo, name],
        );
      }
    }

    // JWT/user branch cache isimleri eski kalmasın diye branch cache temizle
    try {
      await this.cache.del(this.cache.generateKey('branches', 'id', branch.id));
      if (user?.id) {
        await this.cache.del(
          this.cache.generateKey('branches', 'user', user.id),
        );
      }
    } catch {}

    return this.getBranchKasaList(user, Number(branch.id));
  }

  private async getBranchPool(user: any) {
    const requestedBranchId = Number(user?._branch_id);
    let workingUser = user;
    if (Number.isFinite(requestedBranchId) && requestedBranchId > 0) {
      const assigned = await this.loadAssignedBranch(
        String(user?.id || ''),
        requestedBranchId,
      );
      if (assigned) {
        workingUser = {
          ...user,
          selected_branch: 0,
          selected_branch_id: assigned.id,
          branches: [assigned],
        };
      } else if (user?.is_admin) {
        try {
          const pool = this.db.getMainPool();
          const rows = await this.db.executeQuery(
            pool,
            `SELECT b.*,
                    COALESCE(array_agg(k.kasa_no) FILTER (WHERE k.kasa_no IS NOT NULL), '{}') AS kasalar
             FROM branches b
             LEFT JOIN branch_kasas k ON k.branch_id = b.id
             WHERE b.id = $1
             GROUP BY b.id
             LIMIT 1`,
            [requestedBranchId],
          );
          if (rows?.[0]) {
            workingUser = {
              ...user,
              selected_branch: 0,
              selected_branch_id: rows[0].id,
              branches: [rows[0]],
            };
          }
        } catch {}
      }
    }

    const branchIndex = workingUser.selected_branch || 0;
    const branch =
      workingUser?.selected_branch_id && Array.isArray(workingUser?.branches)
        ? workingUser.branches.find(
            (b: any) =>
              String(b?.id) === String(workingUser.selected_branch_id),
          ) || workingUser.branches[branchIndex]
        : workingUser.branches?.[branchIndex];
    if (!branch) throw new Error('Invalid branch selection');
    user = workingUser;

    // Collect kasa numbers: primary + any extras
    let kasa_nos: number[] = [];
    const primary = branch.kasa_no || 1;
    kasa_nos.push(primary);
    if (Array.isArray(branch.kasalar) && branch.kasalar.length > 0) {
      kasa_nos = Array.from(
        new Set([
          primary,
          ...branch.kasalar
            .map((k: any) => Number(k))
            .filter((k: number) => Number.isFinite(k) && k > 0),
        ]),
      );
    } else if (branch.id) {
      try {
        const mainPool = this.db.getMainPool();
        const rows = await this.db.executeQuery(
          mainPool,
          'SELECT kasa_no FROM branch_kasas WHERE branch_id = $1',
          [branch.id],
        );
        const extras = rows
          .map((r: any) => parseInt(r.kasa_no))
          .filter((n: any) => !isNaN(n));
        kasa_nos = Array.from(new Set([primary, ...extras]));
      } catch {}
    }

    let closingHour = 6;
    const rawClosing = (branch as any).closing_hour;
    if (typeof rawClosing === 'number' && Number.isFinite(rawClosing)) {
      closingHour = rawClosing;
    } else if (typeof rawClosing === 'string') {
      const parsed = parseInt(rawClosing, 10);
      if (Number.isFinite(parsed)) {
        closingHour = parsed;
      }
    }

    const pool = this.db.getBranchPool({
      db_host: branch.db_host,
      db_port: branch.db_port,
      db_name: branch.db_name,
      db_user: branch.db_user,
      db_password: this.decryptPassword(branch.db_password),
      connection_mode: branch.connection_mode,
      agent_id: branch.agent_id,
    });
    // expandKasaNosIfStale uzak DB'de 30 gun ads_odeme tarar — IP/agent her ikisinde de
    // saniyeler kaybettirir. Admin'de kasa tanimliysa dogrudan kullan.
    const hasExplicitKasas =
      Array.isArray(branch.kasalar) && branch.kasalar.length > 0;
    let resolvedKasas =
      pool?.__agentId || hasExplicitKasas
        ? kasa_nos
        : await this.expandKasaNosIfStale(pool, kasa_nos);

    // Istemci kasa filtresi (tum raporlar): user._kasa_no
    const filterKasa = Number(user?._kasa_no);
    if (Number.isFinite(filterKasa) && filterKasa > 0) {
      resolvedKasas = [filterKasa];
    }

    return {
      pool,
      kasa_no: resolvedKasas[0] ?? primary,
      kasa_nos: resolvedKasas,
      closingHour,
    };
  }

  private async expandKasaNosIfStale(pool: any, configured: number[]) {
    const base = (Array.isArray(configured) ? configured : [])
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n));
    if (base.length === 0) return [1];

    try {
      const recent = await this.db.executeQuery(
        pool,
        `
        SELECT DISTINCT kasa
        FROM ads_odeme
        WHERE kasa IS NOT NULL
          AND raptar >= (CURRENT_DATE - INTERVAL '30 days')
      `,
        [],
      );
      const active = (recent || [])
        .map((r: any) => Number(r.kasa))
        .filter((n: number) => Number.isFinite(n) && n > 0);
      if (active.length === 0) return base;

      const configuredSet = new Set(base);
      if (active.some((kasa) => configuredSet.has(kasa))) return base;

      return Array.from(new Set<number>(active)).sort((a, b) => a - b);
    } catch {
      return base;
    }
  }

  async getOrders(
    user: any,
    period: string,
    status: 'open' | 'closed',
    startDate?: string,
    endDate?: string,
    type?: 'adisyon' | 'paket',
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const customerExtra = await this.getCustomerExtraSelects(pool);
    const customerJoinOpen = await this.customerJoinOnMustid(
      pool,
      'a.mustid',
      'm',
    );
    const countryLookup = await this.getCountryLookupSql(
      pool,
      'orders',
      'country_ref',
    );
    const safeClosing = Number.isFinite(closingHour)
      ? Math.min(23, Math.max(0, Math.floor(closingHour)))
      : 6;
    const closingTimeStr = `${String(safeClosing).padStart(2, '0')}:00:00`;
    const isBusinessPeriod = period === 'today' || period === 'yesterday';
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );
    let dStart = format(start, 'yyyy-MM-dd');
    let dEnd = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      dStart = biz;
      dEnd = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      dStart = biz;
      dEnd = biz;
    }

    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      dStart = biz;
      dEnd = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      dStart = biz;
      dEnd = biz;
    }

    let typeCondition = '';
    if (type === 'paket') {
      typeCondition = 'AND masano = 99999';
    } else if (type === 'adisyon') {
      typeCondition = 'AND masano != 99999';
    }

    if (status === 'open') {
      let query = `
            SELECT 
                a.adsno,
                SUM(CASE WHEN COALESCE(a.sturu, 0) IN (1, 2, 4) THEN 0 ELSE COALESCE(a.tutar, 0) END) as tutar,
                SUM(COALESCE(a.iskonto, 0)) as iskonto,
                MAX(COALESCE(a.masano, 0)) as masano,
                MAX(COALESCE(a.masano, 0)) as masa_no,
                MAX(a.acsaat) as acilis_saati,
                MAX(a.actar) as tarih,
                MAX(COALESCE(a.adtur, 0)) as adtur,
                MAX(a.kasa) as kasano,
                MAX(a.mustid) as mustid,
                MAX(COALESCE(a.mustcnt, 0)) as person_count,
                MAX(a.country) as country_code,
                MAX(CONCAT(COALESCE(m.adi, ''), ' ', COALESCE(m.soyadi, ''))) as customer_name,
                MAX(${customerExtra.phone}) as customer_phone,
                MAX(${customerExtra.address}) as customer_address
            FROM ads_acik a
            ${customerJoinOpen}
            WHERE a.kasa = ANY($1) ${typeCondition}
        `;
      const params: any[] = [kasa_nos];
      if (period !== 'all') {
        if (isBusinessPeriod) {
          const biz = this.getBusinessDayDate(
            closingHour,
            period === 'today' ? 'today' : 'yesterday',
          );
          const b = new Date(`${biz}T00:00:00Z`);
          const n = new Date(b.getTime() + 24 * 60 * 60 * 1000);
          const nextDate = format(n, 'yyyy-MM-dd');
          query += `
            AND (
              (a.actar = $2::date AND COALESCE(a.acsaat, '00:00:00') >= $4)
              OR (a.actar = $3::date AND COALESCE(a.acsaat, '00:00:00') < $4)
            )
          `;
          params.push(biz, nextDate, closingTimeStr);
        } else {
          query += ` AND a.actar BETWEEN $2::date AND $3::date`;
          params.push(dStart, dEnd);
        }
      }
      query += `
            GROUP BY a.adsno
            ORDER BY a.adsno DESC
        `;
      let rows = await this.db.executeQuery(pool, query, params);
      const canEnrichCountry = Boolean(rows?.length);
      if (!rows || rows.length === 0) {
        const fbQuery = `
                SELECT 
                    a.adsno,
                    SUM(CASE WHEN COALESCE(a.sturu, 0) IN (1, 2, 4) THEN 0 ELSE COALESCE(a.tutar, 0) END) as tutar,
                    MAX(COALESCE(a.masano, 0)) as masano,
                    MAX(COALESCE(a.masano, 0)) as masa_no,
                    MAX(a.acsaat) as acilis_saati,
                    MAX(a.actar) as tarih,
                    MAX(COALESCE(a.adtur, 0)) as adtur,
                    MAX(a.kasa) as kasano,
                    MAX(COALESCE(a.mustcnt, 0)) as person_count,
                    MAX(a.country) as country_code
                FROM ads_acik a
                WHERE a.kasa = ANY($1)
                GROUP BY a.adsno
                ORDER BY a.adsno DESC
                LIMIT 200
            `;
        rows = await this.db.executeQuery(pool, fbQuery, [kasa_nos]);
        if (!rows || rows.length === 0) {
          const fbSingleQuery = `
                    SELECT 
                        a.adsno,
                        SUM(CASE WHEN COALESCE(a.sturu, 0) IN (1, 2, 4) THEN 0 ELSE COALESCE(a.tutar, 0) END) as tutar,
                        MAX(COALESCE(a.masano, 0)) as masano,
                        MAX(COALESCE(a.masano, 0)) as masa_no,
                        MAX(a.acsaat) as acilis_saati,
                        MAX(a.actar) as tarih,
                        MAX(COALESCE(a.adtur, 0)) as adtur,
                        MAX(a.kasa) as kasano,
                        MAX(COALESCE(a.mustcnt, 0)) as person_count,
                        MAX(a.country) as country_code
                    FROM ads_acik a
                    WHERE a.kasa = ANY($1)
                    GROUP BY a.adsno
                    ORDER BY a.adsno DESC
                    LIMIT 200
                `;
          rows = await this.db.executeQuery(pool, fbSingleQuery, [kasa_nos]);
        }
      }
      if (countryLookup.join && canEnrichCountry) {
        const enrichedQuery = `
          SELECT orders.*, ${countryLookup.name} as country_name
          FROM (${query}) orders
          ${countryLookup.join}
        `;
        rows = await this.db.executeQuery(pool, enrichedQuery, params);
      }
      return rows;
    } else {
      // Dashboard ile ayni kaynak: ads_odeme.raptar (kaptar filtresi ciroyu
      // gosterip listeyi bos birakiyordu). Agent uyumu icin tek CTE + LEFT JOIN.
      const w = this.getPeriodWindow(period, closingHour, startDate, endDate);
      const payParams: any[] = [kasa_nos];
      let paymentDateFilter = '';
      if (period !== 'all') {
        if (w.isBusinessPeriod) {
          paymentDateFilter = ` AND o.raptar >= $2 AND o.raptar < $3`;
          payParams.push(w.startTs, w.endTs);
        } else {
          paymentDateFilter =
            ` AND o.raptar >= $2::date AND o.raptar < ($3::date + interval '1 day')`;
          payParams.push(w.startDateOnly, w.endDateOnly);
        }
      }

      const typeCondPayment =
        type === 'paket'
          ? ' AND COALESCE(o.adtur, 0) = 1'
          : type === 'adisyon'
            ? ' AND COALESCE(o.adtur, 0) = 0'
            : '';

      const customerExtraClosed = await this.getCustomerExtraSelects(pool, 'm');
      const customerJoinClosed = await this.customerJoinOnMustid(
        pool,
        'COALESCE(p.payment_mustid, meta.mustid)',
        'm',
      );

      const query = `
            WITH payment_agg AS (
                SELECT
                    o.adsno,
                    COALESCE(o.adtur, 0) as adtur,
                    MAX(o.raptar) as raptar,
                    COALESCE(SUM(COALESCE(o.otutar, 0)), 0) as toplam_tutar,
                    COALESCE(SUM(COALESCE(o.iskonto, 0)), 0) as toplam_iskonto,
                    MAX(o.mustid) as payment_mustid
                FROM ads_odeme o
                WHERE o.kasa = ANY($1)${paymentDateFilter}${typeCondPayment}
                GROUP BY o.adsno, COALESCE(o.adtur, 0)
            ),
            adisyon_meta AS (
                SELECT
                    a.adsno,
                    COALESCE(a.adtur, 0) as adtur,
                    MAX(COALESCE(a.masano, 0)) as masano,
                    MAX(COALESCE(a.sipyer, 0)) as sipyer,
                    MAX(a.raptar) as raptar,
                    MAX(a.kaptar) as kaptar,
                    MAX(a.kapsaat) as kapanis_saati,
                    MAX(a.acsaat) as acilis_saati,
                    MAX(a.garsonno) as garsonno,
                    MAX(a.mustid) as mustid,
                    MAX(COALESCE(a.mustcnt, 0)) as person_count,
                    MAX(a.country) as country_code,
                    COALESCE(SUM(COALESCE(a.tutar, 0)), 0) as toplam_tutar_adisyon
                FROM ads_adisyon a
                INNER JOIN payment_agg p
                  ON p.adsno = a.adsno
                 AND p.adtur = COALESCE(a.adtur, 0)
                WHERE a.kasa = ANY($1)
                GROUP BY a.adsno, COALESCE(a.adtur, 0)
            )
            SELECT
                p.adsno,
                (COALESCE(p.toplam_tutar, 0) + COALESCE(p.toplam_iskonto, 0)) as tutar,
                COALESCE(meta.masano, 0) as masano,
                COALESCE(meta.masano, 0) as masa_no,
                p.adtur,
                COALESCE(meta.sipyer, 0) as sipyer,
                COALESCE(p.raptar, meta.raptar, meta.kaptar) as tarih,
                meta.kapanis_saati,
                meta.acilis_saati,
                per.adi as garson_adi,
                COALESCE(p.payment_mustid, meta.mustid) as mustid,
                COALESCE(p.toplam_iskonto, 0) as iskonto,
                COALESCE(
                  NULLIF(BTRIM(CONCAT(COALESCE(m.adi, ''), ' ', COALESCE(m.soyadi, ''))), ''),
                  m.adi
                ) as customer_name,
                ${customerExtraClosed.phone} as customer_phone,
                ${customerExtraClosed.address} as customer_address,
                COALESCE(meta.person_count, 0) as person_count,
                meta.country_code,
                ${countryLookup.name} as country_name
            FROM payment_agg p
            LEFT JOIN adisyon_meta meta
              ON meta.adsno = p.adsno AND meta.adtur = p.adtur
            LEFT JOIN personel per ON meta.garsonno = per.id
            ${customerJoinClosed}
            ${countryLookup.join.replace(/orders\./g, 'meta.')}
            ORDER BY p.adsno DESC
        `;
      const rows = await this.db.executeQuery(pool, query, payParams);
      try {
        const tipMap = await this.getOrderTipAmounts(
          pool,
          (rows || []).map((r: any) => r.adsno),
        );
        for (const row of rows || []) {
          row.tip_tutar = tipMap.get(String(row.adsno)) || 0;
        }
      } catch {
        for (const row of rows || []) row.tip_tutar = 0;
      }
      return rows;
    }
  }

  async getOrderDetails(
    user: any,
    adsno: string,
    status: 'open' | 'closed',
    date?: string,
    adtur?: number,
  ) {
    const { pool, kasa_nos } = await this.getBranchPool(user);
    const customerExtra = await this.getCustomerExtraSelects(pool);
    const customerJoin = await this.customerJoinOnMustid(pool, 'oi.mustid', 'm');
    const customerJoinClosed = await this.customerJoinOnMustid(
      pool,
      'COALESCE(oi.mustid, pi.payment_mustid, 0)',
      'm',
    );
    const countryLookup = await this.getCountryLookupSql(pool, 'oi', 'country_ref');
    let resolvedAdtur = typeof adtur !== 'undefined' ? adtur : undefined;
    if (typeof resolvedAdtur === 'undefined') {
      try {
        if (status === 'closed') {
          const r = await this.db.executeQuery(
            pool,
            `
            SELECT COALESCE(adtur, CASE WHEN masano = 99999 THEN 1 ELSE 0 END) AS adtur
            FROM ads_adisyon
            WHERE kasa = ANY($1) AND adsno = $2
            ORDER BY kaptar DESC, kapsaat DESC
            LIMIT 1
          `,
            [kasa_nos, adsno],
          );
          if (r && r[0] && typeof r[0].adtur !== 'undefined')
            resolvedAdtur = parseInt(r[0].adtur);
        } else {
          const r = await this.db.executeQuery(
            pool,
            `
            SELECT COALESCE(adtur, CASE WHEN sipyer = 2 OR masano = 99999 THEN 1 ELSE 0 END) AS adtur
            FROM ads_acik
            WHERE kasa = ANY($1) AND adsno = $2
            ORDER BY actar DESC, acsaat DESC
            LIMIT 1
          `,
            [kasa_nos, adsno],
          );
          if (r && r[0] && typeof r[0].adtur !== 'undefined')
            resolvedAdtur = parseInt(r[0].adtur);
        }
      } catch {}
    }

    const productJoin = await this.productJoinOnTicketPlu(pool, 'a.pluid', 'pr', 'di');
    const itemNameSql = this.ticketResolvedNameSql('a.pluid', 'pr', 'di');
    const itemPluSql = this.ticketResolvedPluSql('a.pluid', 'pr', 'di');

    if (status === 'open') {
      const query = `
            WITH order_info AS (
                SELECT 
                    adsno,
                    MAX(COALESCE(adtur, 0)) as adtur,
                    MAX(COALESCE(masano, 0)) as masano,
                    MAX(CAST(COALESCE(sipyer, 0) AS INTEGER)) as sipyer,
                    MAX(garsonno) as garsonno,
                    MAX(mustid) as mustid,
                    MAX(COALESCE(mustcnt, 0)) as person_count,
                    MAX(country) as country_code,
                    MAX(actar) as tarih,
                    MAX(acsaat) as acilis_saati,
                    COALESCE(SUM(iskonto), 0) as toplam_iskonto,
                    COALESCE(SUM(CASE WHEN COALESCE(sturu, 0) IN (1, 2, 4) THEN 0 ELSE COALESCE(tutar, 0) END), 0) as toplam_tutar
                FROM ads_acik
                WHERE kasa = ANY($1) AND adsno = $2 ${typeof resolvedAdtur !== 'undefined' ? 'AND COALESCE(adtur, 0) = $3' : ''}
                GROUP BY adsno
            ),
            order_items AS (
                SELECT 
                    a.adsno,
                    MAX(COALESCE(a.adtur, 0)) as adtur,
                    json_agg(
                        json_build_object(
                            'product_name', ${itemNameSql},
                            'urun_adi', ${itemNameSql},
                            'quantity', COALESCE(a.miktar, 1),
                            'miktar', COALESCE(a.miktar, 1),
                            'price', COALESCE(a.bfiyat, 0),
                            'birim_fiyat', COALESCE(a.bfiyat, 0),
                            'total', COALESCE(a.tutar, 0),
                            'toplam', COALESCE(a.tutar, 0),
                            'discount', COALESCE(a.iskonto, 0),
                            'iskonto', COALESCE(a.iskonto, 0),
                            'ack1', a.ack1,
                            'ack2', a.ack2,
                            'ack3', a.ack3,
                            'sturu', COALESCE(a.sturu, 0),
                            'pluid', ${itemPluSql},
                            'row_id', a.ctid::text,
                            'kasa', a.kasa,
                            'adtur', COALESCE(a.adtur, 0)
                        )
                        ORDER BY a.actar, a.acsaat
                    ) as items
                FROM ads_acik a
                ${productJoin}
                WHERE a.kasa = ANY($1) AND a.adsno = $2 ${typeof resolvedAdtur !== 'undefined' ? 'AND COALESCE(a.adtur, 0) = $3' : ''} AND a.pluid IS NOT NULL
                GROUP BY a.adsno
            )
            SELECT
                oi.adsno,
                oi.adtur,
                oi.masano,
                oi.masano as masa_no,
                oi.sipyer,
                CASE 
                  WHEN oi.sipyer = 1 THEN 'Hızlı Satış'
                  WHEN oi.sipyer = 2 THEN 'Paket'
                  WHEN oi.sipyer = 3 THEN 'Adisyon'
                  ELSE 'Diğer'
                END as sipyer_name,
                p.adi as garson,
                m.adi as customer_name,
                ${customerExtra.phone} as customer_phone,
                ${customerExtra.address} as customer_address,
                oi.mustid,
                oi.person_count,
                oi.country_code,
                ${countryLookup.name} as country_name,
                oi.tarih,
                oi.acilis_saati,
                NULL as kapanis_saati,
                oi.toplam_iskonto,
                oi.toplam_tutar,
                od.odmname as payment_name,
                COALESCE(items.items, '[]'::json) as items
            FROM order_info oi
            LEFT JOIN personel p ON oi.garsonno = p.id
            ${customerJoin}
            ${countryLookup.join}
            LEFT JOIN ads_odeme o ON o.adsno = oi.adsno AND o.kasa = ANY($1) ${typeof resolvedAdtur !== 'undefined' ? 'AND COALESCE(o.adtur, 0) = $3' : ''}
            LEFT JOIN ads_odmsekli od ON o.otip = od.odmno
            LEFT JOIN order_items items ON items.adsno = oi.adsno
        `;
      const params =
        typeof resolvedAdtur !== 'undefined'
          ? [kasa_nos, adsno, resolvedAdtur]
          : [kasa_nos, adsno];
      const rows = await this.db.executeQuery(pool, query, params);
      const openRow = rows[0] || null;
      if (!openRow) return null;
      openRow.tip_tutar = 0;
      return openRow;
    } else {
      const query = `
            WITH order_info AS (
                SELECT 
                    adsno,
                    MAX(COALESCE(adtur, 0)) as adtur,
                    MAX(COALESCE(masano, 0)) as masano,
                    MAX(CAST(COALESCE(sipyer, 0) AS INTEGER)) as sipyer,
                    MAX(garsonno) as garsonno,
                    MAX(mustid) as mustid,
                    MAX(COALESCE(mustcnt, 0)) as person_count,
                    MAX(country) as country_code,
                    MAX(acsaat) as acilis_saati,
                    MAX(kapsaat) as kapanis_saati
                FROM ads_adisyon
                WHERE kasa = ANY($1) AND adsno = $2 ${typeof resolvedAdtur !== 'undefined' ? 'AND COALESCE(adtur, 0) = $3' : ''}
                GROUP BY adsno
            ),
            order_items AS (
                SELECT 
                    a.adsno,
                    json_agg(
                        json_build_object(
                            'product_name', ${itemNameSql},
                            'urun_adi', ${itemNameSql},
                            'quantity', COALESCE(a.miktar, 1),
                            'miktar', COALESCE(a.miktar, 1),
                            'price', COALESCE(a.bfiyat, 0),
                            'birim_fiyat', COALESCE(a.bfiyat, 0),
                            'total', COALESCE(a.tutar, 0),
                            'toplam', COALESCE(a.tutar, 0),
                            'discount', COALESCE(a.iskonto, 0),
                            'iskonto', COALESCE(a.iskonto, 0),
                            'ack1', a.ack1,
                            'ack2', a.ack2,
                            'ack3', a.ack3,
                            'sturu', COALESCE(a.sturu, 0),
                            'pluid', ${itemPluSql}
                        )
                        ORDER BY a.kaptar, a.kapsaat
                    ) as items
                FROM ads_adisyon a
                ${productJoin}
                WHERE a.kasa = ANY($1) AND a.adsno = $2 ${typeof resolvedAdtur !== 'undefined' ? 'AND COALESCE(a.adtur, 0) = $3' : ''} AND a.pluid IS NOT NULL
                GROUP BY a.adsno
            ),
            payment_info AS (
                SELECT
                    adsno,
                    MAX(raptar) as tarih,
                    COALESCE(SUM(iskonto), 0) as toplam_iskonto,
                    COALESCE(SUM(otutar), 0) as toplam_tutar,
                    MAX(mustid) as payment_mustid
                FROM ads_odeme
                WHERE kasa = ANY($1) AND adsno = $2 ${typeof resolvedAdtur !== 'undefined' ? 'AND COALESCE(adtur, 0) = $3' : ''}
                GROUP BY adsno
            )
            SELECT
                oi.adsno,
                oi.adtur,
                oi.masano,
                oi.masano as masa_no,
                oi.sipyer,
                CASE 
                  WHEN oi.sipyer = 1 THEN 'Hızlı Satış'
                  WHEN oi.sipyer = 2 THEN 'Paket'
                  WHEN oi.sipyer = 3 THEN 'Adisyon'
                  ELSE 'Diğer'
                END as sipyer_name,
                p.adi as garson,
                m.adi as customer_name,
                ${customerExtra.phone} as customer_phone,
                ${customerExtra.address} as customer_address,
                COALESCE(oi.mustid, pi.payment_mustid) as mustid,
                oi.person_count,
                oi.country_code,
                ${countryLookup.name} as country_name,
                COALESCE(pi.tarih, CURRENT_DATE) as tarih,
                oi.acilis_saati,
                oi.kapanis_saati,
                COALESCE(pi.toplam_iskonto, 0) as toplam_iskonto,
                COALESCE(pi.toplam_tutar, 0) as toplam_tutar,
                od.odmname as payment_name,
                COALESCE(items.items, '[]'::json) as items
            FROM order_info oi
            LEFT JOIN payment_info pi ON pi.adsno = oi.adsno
            LEFT JOIN personel p ON oi.garsonno = p.id
            ${customerJoinClosed}
            ${countryLookup.join}
            LEFT JOIN ads_odeme o ON o.adsno = oi.adsno AND o.kasa = ANY($1) ${typeof resolvedAdtur !== 'undefined' ? 'AND COALESCE(o.adtur, 0) = $3' : ''}
            LEFT JOIN ads_odmsekli od ON o.otip = od.odmno
            LEFT JOIN order_items items ON items.adsno = oi.adsno
            LIMIT 1
        `;
      const rows = await this.db.executeQuery(
        pool,
        query,
        typeof resolvedAdtur !== 'undefined'
          ? [kasa_nos, adsno, resolvedAdtur]
          : [kasa_nos, adsno],
      );
      const closedRow = rows[0] || null;
      if (!closedRow) return null;
      closedRow.tip_tutar = await this.getOrderTipAmount(pool, adsno);
      return closedRow;
    }
  }

  async getGuestNationalityReport(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    this.ensureReportAllowed(user, 'guest_nationality');
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );
    let dStart = format(start, 'yyyy-MM-dd');
    let dEnd = format(end, 'yyyy-MM-dd');
    if (period === 'today' || period === 'yesterday') {
      const businessDate = this.getBusinessDayDate(
        closingHour,
        period === 'today' ? 'today' : 'yesterday',
      );
      dStart = businessDate;
      dEnd = businessDate;
    }

    const countryLookup = await this.getCountryLookupSql(
      pool,
      'orders',
      'country_ref',
    );
    const query = `
      WITH orders AS (
        SELECT
          a.adsno,
          COALESCE(a.adtur, 0) as adtur,
          DATE(COALESCE(a.kaptar, a.raptar)) as tarih,
          MAX(COALESCE(a.masano, 0)) as masa_no,
          MAX(COALESCE(a.mustcnt, 0))::int as person_count,
          MAX(a.country) as country_code,
          MAX(a.kapsaat) as kapanis_saati,
          COALESCE(SUM(COALESCE(a.tutar, 0)), 0) as total_amount
        FROM ads_adisyon a
        WHERE a.kasa = ANY($1)
          AND DATE(COALESCE(a.kaptar, a.raptar)) BETWEEN $2::date AND $3::date
        GROUP BY
          a.adsno,
          COALESCE(a.adtur, 0),
          DATE(COALESCE(a.kaptar, a.raptar))
      )
      SELECT
        orders.*,
        ${countryLookup.name} as country_name
      FROM orders
      ${countryLookup.join}
      ORDER BY orders.tarih DESC, orders.kapanis_saati DESC, orders.adsno DESC
    `;
    const rows = await this.db.executeQuery(pool, query, [
      kasa_nos,
      dStart,
      dEnd,
    ]);
    const normalized = rows.map((row: any) => ({
      ...row,
      person_count: Number(row.person_count || 0),
      total_amount: Number(row.total_amount || 0),
      country_name: row.country_name || row.country_code || 'Belirtilmemiş',
    }));
    const totalGuests = normalized.reduce(
      (sum: number, row: any) => sum + row.person_count,
      0,
    );
    const countries = Array.from(
      new Set(normalized.map((row: any) => row.country_name)),
    ).sort((a, b) => String(a).localeCompare(String(b), 'tr'));

    return {
      data: normalized,
      summary: {
        order_count: normalized.length,
        total_guests: totalGuests,
        total_amount: normalized.reduce(
          (sum: number, row: any) => sum + row.total_amount,
          0,
        ),
        country_count: countries.filter((name) => name !== 'Belirtilmemiş')
          .length,
        avg_guests:
          normalized.length > 0 ? totalGuests / normalized.length : 0,
      },
      countries,
    };
  }

  async debugOrderCheck(user: any, adsno: string) {
    const { pool, kasa_nos } = await this.getBranchPool(user);
    const openCountQuery = `SELECT COUNT(*)::int as count FROM ads_acik WHERE adsno = $2 AND kasa = ANY($1)`;
    const closedCountQuery = `SELECT COUNT(*)::int as count FROM ads_adisyon WHERE adsno = $2 AND kasa = ANY($1)`;
    const openItemsQuery = `
      SELECT a.pluid, a.miktar, a.bfiyat, a.tutar, a.sturu, a.ack1, a.actar, a.acsaat
      FROM ads_acik a
      WHERE a.adsno = $2 AND a.kasa = ANY($1)
      ORDER BY a.actar DESC
      LIMIT 5
    `;
    const closedItemsQuery = `
      SELECT a.pluid, a.miktar, a.bfiyat, a.tutar, a.sturu, a.ack1, a.kaptar, a.kapsaat
      FROM ads_adisyon a
      WHERE a.adsno = $2 AND a.kasa = ANY($1)
      ORDER BY a.kaptar DESC
      LIMIT 5
    `;
    const openCount = await this.db.executeQuery(pool, openCountQuery, [
      kasa_nos,
      adsno,
    ]);
    const closedCount = await this.db.executeQuery(pool, closedCountQuery, [
      kasa_nos,
      adsno,
    ]);
    const openItems = await this.db.executeQuery(pool, openItemsQuery, [
      kasa_nos,
      adsno,
    ]);
    const closedItems = await this.db.executeQuery(pool, closedItemsQuery, [
      kasa_nos,
      adsno,
    ]);
    return {
      adsno,
      kasa_nos,
      open: {
        count: openCount[0]?.count ?? 0,
        sample_items: openItems,
      },
      closed: {
        count: closedCount[0]?.count ?? 0,
        sample_items: closedItems,
      },
    };
  }

  async updateOpenOrderItemStatus(user: any, body: any) {
    const action = String(body?.action || '').trim();
    const statusByAction: Record<string, number> = {
      ikram: 1,
      iptal: 4,
      normal: 0,
    };
    if (!(action in statusByAction)) {
      throw new BadRequestException('Geçersiz işlem');
    }

    const rowId = String(body?.row_id || '').trim();
    const updateAll = body?.all === true || body?.all === 'true' || body?.all === 1;
    if (!updateAll && !/^\(\d+,\d+\)$/.test(rowId)) {
      throw new BadRequestException('Geçersiz ürün kimliği');
    }

    const adsno = String(body?.adsno || '').trim();
    if (!adsno) {
      throw new BadRequestException('Adisyon numarası gerekli');
    }

    const adtur =
      typeof body?.adtur !== 'undefined' && body?.adtur !== null
        ? Number(body.adtur)
        : undefined;
    if (typeof adtur !== 'undefined' && !Number.isFinite(adtur)) {
      throw new BadRequestException('Geçersiz adisyon tipi');
    }

    const requestedQuantity = Number(body?.quantity ?? 1);
    if (!Number.isFinite(requestedQuantity) || requestedQuantity <= 0) {
      throw new BadRequestException('Geçersiz adet');
    }

    const note =
      action === 'iptal' || action === 'ikram'
        ? String(body?.note || '').trim().slice(0, 250)
        : '';

    if (action === 'normal') {
      try {
        this.ensureReportAllowed(user, 'open_order_item_cancel');
      } catch {
        this.ensureReportAllowed(user, 'open_order_item_gift');
      }
    } else {
      this.ensureReportAllowed(
        user,
        action === 'ikram' ? 'open_order_item_gift' : 'open_order_item_cancel',
      );
    }

    const { pool, kasa_nos } = await this.getBranchPool(user);
    const status = statusByAction[action];
    const client = await pool.connect();
    let updatedItem: any = null;

    try {
      await client.query('BEGIN');

      const columnRes = await client.query(
        `
          SELECT c.column_name
          FROM information_schema.columns c
          WHERE c.table_schema = current_schema()
            AND c.table_name = 'ads_acik'
            AND c.is_generated = 'NEVER'
            AND c.identity_generation IS NULL
            AND c.column_name NOT IN (
              SELECT kcu.column_name
              FROM information_schema.table_constraints tc
              JOIN information_schema.key_column_usage kcu
                ON tc.constraint_name = kcu.constraint_name
               AND tc.table_schema = kcu.table_schema
              WHERE tc.table_schema = current_schema()
                AND tc.table_name = 'ads_acik'
                AND tc.constraint_type = 'PRIMARY KEY'
            )
          ORDER BY c.ordinal_position
        `,
      );
      const columns = columnRes.rows.map((row: any) => String(row.column_name));
      const hasAck1 = columns.some((column) => column.toLowerCase() === 'ack1');

      if (updateAll) {
        const selectParams: any[] = [kasa_nos, adsno];
        const adturFilter =
          typeof adtur !== 'undefined'
            ? `AND COALESCE(adtur, 0) = $${selectParams.length + 1}`
            : '';
        if (typeof adtur !== 'undefined') {
          selectParams.push(adtur);
        }

        const currentItems = await client.query(
          `
            SELECT
              ctid::text as row_id,
              adsno,
              COALESCE(adtur, 0) as adtur,
              pluid,
              miktar,
              bfiyat,
              tutar,
              COALESCE(sturu, 0) as sturu
            FROM ads_acik
            WHERE kasa = ANY($1)
              AND adsno = $2
              ${adturFilter}
              AND pluid IS NOT NULL
              AND COALESCE(sturu, 0) <> $${selectParams.length + 1}
            FOR UPDATE
          `,
          [...selectParams, status],
        );

        if (currentItems.rows.length === 0) {
          throw new NotFoundException('İptal edilecek ürün bulunamadı');
        }

        const updatedItems: any[] = [];
        for (const row of currentItems.rows) {
          const updateSet = ['sturu = $1'];
          const updateParams: any[] = [status, row.row_id];
          if (hasAck1 && note) {
            updateSet.push(`ack1 = $${updateParams.length + 1}`);
            updateParams.push(note);
          }

          const updateRes = await client.query(
            `
              UPDATE ads_acik
              SET ${updateSet.join(', ')}
              WHERE ctid = $2::tid
              RETURNING
                adsno,
                COALESCE(adtur, 0) as adtur,
                pluid,
                miktar,
                bfiyat,
                tutar,
                COALESCE(sturu, 0) as sturu,
                ctid::text as row_id
            `,
            updateParams,
          );
          if (updateRes.rows[0]) {
            updatedItems.push(updateRes.rows[0]);
          }
        }

        updatedItem = updatedItems;
        await client.query('COMMIT');
        await this.cache.delPattern(`dashboard_v2:${user.id}:*`);
        return { success: true, items: updatedItem, count: updatedItems.length };
      }

      const selectParams: any[] = [kasa_nos, adsno, rowId];
      const adturFilter =
        typeof adtur !== 'undefined' ? `AND COALESCE(adtur, 0) = $4` : '';
      if (typeof adtur !== 'undefined') {
        selectParams.push(adtur);
      }

      let currentRes = await client.query(
        `
          SELECT *, ctid::text as row_id
          FROM ads_acik
          WHERE kasa = ANY($1)
            AND adsno = $2
            AND ctid = $3::tid
            ${adturFilter}
            AND pluid IS NOT NULL
          FOR UPDATE
        `,
        selectParams,
      );

      if (currentRes.rows.length === 0) {
        const fallbackPluid = Number(body?.pluid);
        if (Number.isFinite(fallbackPluid)) {
          const fallbackParams: any[] = [kasa_nos, adsno, fallbackPluid];
          const fallbackAdturFilter =
            typeof adtur !== 'undefined'
              ? `AND COALESCE(adtur, 0) = $${fallbackParams.length + 1}`
              : '';
          if (typeof adtur !== 'undefined') {
            fallbackParams.push(adtur);
          }
          currentRes = await client.query(
            `
              SELECT *, ctid::text as row_id
              FROM ads_acik
              WHERE kasa = ANY($1)
                AND adsno = $2
                AND pluid = $3
                ${fallbackAdturFilter}
                AND pluid IS NOT NULL
              ORDER BY
                CASE WHEN COALESCE(sturu, 0) = $${fallbackParams.length + 1} THEN 1 ELSE 0 END,
                actar,
                acsaat,
                ctid
              LIMIT 1
              FOR UPDATE
            `,
            [...fallbackParams, status],
          );
        }
      }

      if (currentRes.rows.length === 0) {
        throw new NotFoundException('Ürün bulunamadı');
      }

      const current = currentRes.rows[0];
      const currentQuantity = Number(current.miktar ?? 1);
      if (!Number.isFinite(currentQuantity) || currentQuantity <= 0) {
        throw new BadRequestException('Ürün adedi geçersiz');
      }

      const quantity = Math.min(requestedQuantity, currentQuantity);
      const currentTotal = Number(current.tutar ?? 0);
      const selectedTotal =
        currentQuantity > 0 ? (currentTotal * quantity) / currentQuantity : 0;
      const remainingQuantity = currentQuantity - quantity;
      const remainingTotal = currentTotal - selectedTotal;

      if (remainingQuantity > 0 && quantity < currentQuantity) {
        if (columns.length === 0) {
          throw new BadRequestException('ads_acik kolonları okunamadı');
        }

        const insertColumns = columns.map((column) => this.quoteIdent(column));
        const insertValues = columns.map((column) => {
          const lower = column.toLowerCase();
          if (lower === 'miktar') return '$1';
          if (lower === 'tutar') return '$2';
          if (lower === 'sturu') return '$3';
          if (lower === 'ack1' && note) return '$4';
          return this.quoteIdent(column);
        });

        const insertRes = await client.query(
          `
            INSERT INTO ads_acik (${insertColumns.join(', ')})
            SELECT ${insertValues.join(', ')}
            FROM ads_acik
            WHERE ctid = $5::tid
            RETURNING
              adsno,
              COALESCE(adtur, 0) as adtur,
              pluid,
              miktar,
              bfiyat,
              tutar,
              COALESCE(sturu, 0) as sturu,
              ctid::text as row_id
          `,
          [quantity, selectedTotal, status, note, rowId],
        );

        const updateSet = [
          'miktar = $1',
          'tutar = $2',
        ];
        const updateParams: any[] = [remainingQuantity, remainingTotal, rowId];
        await client.query(
          `
            UPDATE ads_acik
            SET ${updateSet.join(', ')}
            WHERE ctid = $3::tid
          `,
          updateParams,
        );

        updatedItem = insertRes.rows[0];
      } else {
        const updateSet = ['sturu = $1'];
        const updateParams: any[] = [status, rowId];
        if (hasAck1 && note) {
          updateSet.push(`ack1 = $${updateParams.length + 1}`);
          updateParams.push(note);
        }

        const updateRes = await client.query(
          `
            UPDATE ads_acik
            SET ${updateSet.join(', ')}
            WHERE ctid = $2::tid
            RETURNING
              adsno,
              COALESCE(adtur, 0) as adtur,
              pluid,
              miktar,
              bfiyat,
              tutar,
              COALESCE(sturu, 0) as sturu,
              ctid::text as row_id
          `,
          updateParams,
        );

        updatedItem = updateRes.rows[0];
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    await this.cache.delPattern(`dashboard_v2:${user.id}:*`);
    return { success: true, item: updatedItem };
  }

  async updateOpenOrderDiscount(user: any, body: any) {
    this.ensureReportAllowed(user, 'open_order_discount');

    const adsno = String(body?.adsno || '').trim();
    if (!adsno) {
      throw new BadRequestException('Adisyon numarası gerekli');
    }

    const mode = String(body?.mode || '').trim();
    if (mode !== 'amount' && mode !== 'percent') {
      throw new BadRequestException('Geçersiz indirim tipi');
    }

    const value = Number(body?.value);
    if (!Number.isFinite(value) || value < 0) {
      throw new BadRequestException('Geçersiz indirim değeri');
    }

    const adtur =
      typeof body?.adtur !== 'undefined' && body?.adtur !== null
        ? Number(body.adtur)
        : undefined;
    if (typeof adtur !== 'undefined' && !Number.isFinite(adtur)) {
      throw new BadRequestException('Geçersiz adisyon tipi');
    }

    const { pool, kasa_nos } = await this.getBranchPool(user);
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const params: any[] = [kasa_nos, adsno];
      const adturFilter =
        typeof adtur !== 'undefined' ? `AND COALESCE(adtur, 0) = $3` : '';
      if (typeof adtur !== 'undefined') {
        params.push(adtur);
      }

      const rows = await client.query(
        `
          SELECT
            ctid::text as row_id,
            CASE WHEN COALESCE(sturu, 0) IN (1, 2, 4) THEN 0 ELSE COALESCE(tutar, 0) END as tutar
          FROM ads_acik
          WHERE kasa = ANY($1)
            AND adsno = $2
            ${adturFilter}
            AND pluid IS NOT NULL
          FOR UPDATE
        `,
        params,
      );

      if (rows.rows.length === 0) {
        throw new NotFoundException('Adisyon bulunamadı');
      }

      const currentTotal = rows.rows.reduce(
        (sum: number, row: any) => sum + Number(row.tutar || 0),
        0,
      );
      const requestedBaseTotal = Number(body?.base_total);
      const grossTotal =
        Number.isFinite(requestedBaseTotal) && requestedBaseTotal > 0
          ? requestedBaseTotal
          : currentTotal;
      const discount =
        mode === 'percent' ? (grossTotal * Math.min(value, 100)) / 100 : value;
      const boundedDiscount = Math.min(Math.max(discount, 0), grossTotal);
      const targetNetTotal = grossTotal - boundedDiscount;
      const positiveRows = rows.rows.filter(
        (row: any) => Number(row.tutar || 0) > 0,
      );
      const weightedRows = positiveRows.length > 0 ? positiveRows : rows.rows;
      const weightTotal = weightedRows.reduce(
        (sum: number, row: any) => sum + Math.max(Number(row.tutar || 0), 0),
        0,
      );

      let allocatedNet = 0;
      let allocatedDiscount = 0;
      const allocations = weightedRows.map((row: any, index: number) => {
        const isLast = index === weightedRows.length - 1;
        const weight =
          weightTotal > 0
            ? Math.max(Number(row.tutar || 0), 0) / weightTotal
            : 1 / weightedRows.length;
        const net = isLast
          ? targetNetTotal - allocatedNet
          : Math.round(targetNetTotal * weight * 100) / 100;
        const rowDiscount = isLast
          ? boundedDiscount - allocatedDiscount
          : Math.round(boundedDiscount * weight * 100) / 100;
        allocatedNet += net;
        allocatedDiscount += rowDiscount;
        return {
          rowId: row.row_id,
          net: Math.max(net, 0),
          discount: Math.max(rowDiscount, 0),
        };
      });

      const tutarCase = allocations
        .map((_, index) => `WHEN ctid = $${index * 3 + 1}::tid THEN $${index * 3 + 2}`)
        .join(' ');
      const iskontoCase = allocations
        .map((_, index) => `WHEN ctid = $${index * 3 + 1}::tid THEN $${index * 3 + 3}`)
        .join(' ');
      const updateParams: any[] = allocations.flatMap((allocation) => [
        allocation.rowId,
        allocation.net,
        allocation.discount,
      ]);
      const kasaParamIndex = updateParams.length + 1;
      const adsnoParamIndex = updateParams.length + 2;
      updateParams.push(kasa_nos, adsno);
      const updateAdturFilter =
        typeof adtur !== 'undefined'
          ? `AND COALESCE(adtur, 0) = $${updateParams.length + 1}`
          : '';
      if (typeof adtur !== 'undefined') {
        updateParams.push(adtur);
      }

      const updateRes = await client.query(
        `
          UPDATE ads_acik
          SET
            tutar = CASE ${tutarCase} ELSE tutar END,
            iskonto = CASE ${iskontoCase} ELSE 0 END
          WHERE kasa = ANY($${kasaParamIndex})
            AND adsno = $${adsnoParamIndex}
            ${updateAdturFilter}
          RETURNING ctid::text
        `,
        updateParams,
      );

      if (updateRes.rowCount === 0) {
        throw new NotFoundException('Adisyon bulunamadı');
      }

      await client.query('COMMIT');

      await this.cache.delPattern(`dashboard_v2:${user.id}:*`);
      return {
        success: true,
        discount: boundedDiscount,
        gross_total: grossTotal,
        net_total: grossTotal - boundedDiscount,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Kapalı adisyon bahşiş düzeltme (garsontip).
   * tip_tutar=0 ise kayıtlar silinir; >0 ise tek satıra yazılır.
   */
  async updateOrderTip(user: any, body: any) {
    this.ensureReportAllowed(user, 'order_tip_edit');

    const adsno = String(body?.adsno || '').trim();
    if (!adsno) {
      throw new BadRequestException('Adisyon numarası gerekli');
    }

    const tipRaw = Number(
      String(body?.tip_tutar ?? body?.tip ?? '')
        .replace(/\s/g, '')
        .replace(',', '.'),
    );
    if (!Number.isFinite(tipRaw) || tipRaw < 0) {
      throw new BadRequestException('Geçersiz bahşiş tutarı');
    }
    const tipTutar = Math.round(tipRaw * 100) / 100;

    const { pool, kasa_nos } = await this.getBranchPool(user);
    if (!(await this.hasTable(pool, 'garsontip'))) {
      throw new BadRequestException('Bu şubede bahşiş tablosu yok');
    }
    if (!(await this.hasColumn(pool, 'garsontip', 'tiptutar'))) {
      throw new BadRequestException('Bahşiş kolonu bulunamadı');
    }
    if (!(await this.hasColumn(pool, 'garsontip', 'adsno'))) {
      throw new BadRequestException('Bahşiş adsno kolonu bulunamadı');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const closed = await client.query(
        `
        SELECT
          COUNT(*)::int as n,
          MAX(COALESCE(masano, 0)) as masano,
          MAX(garsonno) as garsonno,
          MAX(COALESCE(kaptar, raptar, CURRENT_DATE)) as tarih
        FROM ads_adisyon
        WHERE kasa = ANY($1) AND adsno::text = $2::text
        `,
        [kasa_nos, adsno],
      );
      const hasAdisyon = Number(closed.rows?.[0]?.n || 0) > 0;
      if (!hasAdisyon) {
        const paid = await client.query(
          `
          SELECT 1 FROM ads_odeme
          WHERE kasa = ANY($1) AND adsno::text = $2::text
          LIMIT 1
          `,
          [kasa_nos, adsno],
        );
        if (!paid.rows?.length) {
          throw new NotFoundException('Adisyon bulunamadı');
        }
      }

      await client.query(
        `DELETE FROM garsontip WHERE adsno::text = $1::text`,
        [adsno],
      );

      if (tipTutar > 0) {
        const cols = await client.query(
          `
          SELECT lower(column_name) as column_name
          FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND lower(table_name) = 'garsontip'
          `,
        );
        const colSet = new Set(
          (cols.rows || []).map((r: any) => String(r.column_name)),
        );
        const meta = closed.rows?.[0] || {};
        const fields: string[] = [];
        const values: string[] = [];
        const params: any[] = [];
        const add = (col: string, val: any) => {
          if (!colSet.has(col)) return;
          params.push(val);
          fields.push(col);
          values.push(`$${params.length}`);
        };

        if (colSet.has('sirano')) {
          const next = await client.query(
            `SELECT COALESCE(MAX(sirano), 0) + 1 AS n FROM garsontip`,
          );
          add('sirano', Number(next.rows?.[0]?.n) || 1);
        }
        if (colSet.has('oid')) {
          const next = await client.query(
            `SELECT COALESCE(MAX(oid), 0) + 1 AS n FROM garsontip`,
          );
          add('oid', Number(next.rows?.[0]?.n) || 1);
        }
        add('adsno', Number(adsno) || adsno);
        add('tiptutar', tipTutar);
        add('garson', Number(meta.garsonno) || 0);
        add('masa', Number(meta.masano) || 0);
        if (colSet.has('tarih')) {
          add('tarih', meta.tarih || new Date());
        }

        if (!fields.includes('tiptutar') || !fields.includes('adsno')) {
          throw new BadRequestException('Bahşiş kaydı yazılamadı');
        }

        await client.query(
          `INSERT INTO garsontip (${fields.join(', ')}) VALUES (${values.join(', ')})`,
          params,
        );
      }

      await client.query('COMMIT');
      return { ok: true, adsno, tip_tutar: tipTutar };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async getCustomerById(user: any, id: number) {
    const { pool } = await this.getBranchPool(user);
    const extra = await this.getCustomerExtraSelects(pool, 'm');
    const hasId = await this.hasColumn(pool, 'ads_musteri', 'id');
    const hasMustid = await this.hasColumn(pool, 'ads_musteri', 'mustid');
    const idExpr = hasId ? 'm.id' : hasMustid ? 'm.mustid' : 'NULL';
    const where = [
      hasMustid ? 'm.mustid = $1' : null,
      hasId ? 'm.id = $1' : null,
    ]
      .filter(Boolean)
      .join(' OR ');
    if (!where) return null;
    const q = `
      SELECT ${idExpr} as id, m.adi, COALESCE(m.soyadi, '') as soyadi,
             ${extra.phone} as phone,
             ${extra.address} as address
      FROM ads_musteri m
      WHERE ${where}
      LIMIT 1
    `;
    const rows = await this.db.executeQuery(pool, q, [id]);
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      first_name: r.adi,
      last_name: r.soyadi,
      full_name: `${r.adi}${r.soyadi ? ' ' + r.soyadi : ''}`,
      phone: r.phone || null,
      address: r.address || null,
    };
  }

  private async dynamicMenuFlagSql(pool: any, alias = 'p') {
    const { predicate, hasFlag } = await this.getDynamicMenuPredicate(pool, alias);
    const parts: string[] = [];
    if (hasFlag) parts.push(predicate);
    if (await this.hasColumn(pool, 'product', 'pr_isdynamic')) {
      parts.push(`COALESCE(${alias}.pr_isdynamic, false) = true`);
    }
    return parts.length ? `(${parts.join(' OR ')})` : 'FALSE';
  }

  private async getDynamicMenuPredicate(pool: any, alias = 'p') {
    const rows = await this.db
      .executeQuery(
        pool,
        `
        SELECT lower(column_name) as col, lower(data_type) as data_type
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'product'
          AND lower(column_name) IN ('menu', 'menumu', 'dinamik', 'is_menu')
      `,
        [],
      )
      .catch(() => []);
    const parts: string[] = [];
    for (const row of rows || []) {
      const col = `${alias}.${row.col}`;
      const dt = String(row.data_type || '');
      if (dt.includes('bool')) {
        parts.push(`COALESCE(${col}, false) = true`);
        continue;
      }
      // MicPOS: 0 = ürün, 1 = sabit menü, 2 = dinamik menü (fiyatı 0, ciro içerideki ürünlerden)
      if (row.col === 'menu') {
        parts.push(`COALESCE(${col}, 0) = 2`);
      } else {
        parts.push(`COALESCE(${col}, 0) <> 0`);
      }
    }
    if (parts.length === 0) {
      return { predicate: 'FALSE', hasFlag: false };
    }
    return { predicate: `(${parts.join(' OR ')})`, hasFlag: true };
  }

  private async resolveColumn(
    pool: any,
    table: string,
    candidates: string[],
  ): Promise<string | null> {
    for (const col of candidates) {
      if (await this.hasColumn(pool, table, col)) return col;
    }
    return null;
  }

  private starMenuPredicate(nameExpr: string) {
    return `(
      BTRIM(COALESCE(${nameExpr}, '')) LIKE '*%'
      OR BTRIM(COALESCE(${nameExpr}, '')) LIKE '%*'
    )`;
  }

  private menuIncludedAddonPredicate(nameExpr: string, groupExpr: string) {
    const name = `LOWER(BTRIM(COALESCE(${nameExpr}, '')))`;
    const group = `LOWER(BTRIM(COALESCE(${groupExpr}, '')))`;
    return `(
      ${name} LIKE '%sos%' OR ${group} LIKE '%sos%'
      OR ${name} LIKE '%ayran%' OR ${group} LIKE '%ayran%'
      OR ${name} LIKE '%içecek%' OR ${name} LIKE '%icecek%'
      OR ${group} LIKE '%içecek%' OR ${group} LIKE '%icecek%'
      OR ${group} LIKE '%free%'
      OR ${group} LIKE '%salata%'
      OR ${name} LIKE '%orijinal%' OR ${name} LIKE '%original%'
      OR ${name} LIKE '%cola%' OR ${name} LIKE '%fanta%' OR ${name} LIKE '%sprite%'
      OR ${name} LIKE '%cappy%' OR ${name} LIKE '%gazoz%'
      OR ${name} LIKE '%limonata%' OR ${name} LIKE '%ice tea%' OR ${name} LIKE '%icetea%'
      OR ${name} IN ('su', 'su d') OR ${name} LIKE 'su %'
      OR ${name} LIKE '%domates%' OR ${name} LIKE '%soğan%' OR ${name} LIKE '%sogan%'
      OR ${name} LIKE '%turşu%' OR ${name} LIKE '%tursu%'
      OR ${name} LIKE '%maydanoz%' OR ${name} LIKE '%jalapeno%'
      OR ${name} LIKE '%lahana%' OR ${name} LIKE '%marul%'
    )`;
  }

  private meaningfulNameSql(expr: string, pluExpr: string) {
    return `NULLIF(NULLIF(BTRIM(COALESCE(${expr}::text, '')), ''), BTRIM(${pluExpr}::text))`;
  }

  private ticketResolvedPluSql(
    ticketPluExpr: string,
    productAlias = 'p',
    dynaAlias = 'di',
  ) {
    return `COALESCE(${productAlias}.plu, ${dynaAlias}.sp_id, ${ticketPluExpr})`;
  }

  private ticketResolvedNameSql(
    ticketPluExpr: string,
    productAlias = 'p',
    dynaAlias = 'di',
  ) {
    return `COALESCE(NULLIF(BTRIM(COALESCE(${productAlias}.product_name::text, '')), ''), NULLIF(BTRIM(COALESCE(${dynaAlias}.adi::text, '')), ''), CAST(${this.ticketResolvedPluSql(ticketPluExpr, productAlias, dynaAlias)} AS VARCHAR))`;
  }

  private async productJoinOnTicketPlu(
    pool: any,
    ticketPluExpr: string,
    alias = 'p',
    dynaAlias = 'di',
  ) {
    const hasId = await this.hasColumn(pool, 'product', 'id');
    const hasKod = await this.hasColumn(pool, 'product', 'kod');
    const hasDyna = await this.hasTable(pool, 'dyna_icerik');
    const dynaAdiCol = hasDyna
      ? await this.resolveColumn(pool, 'dyna_icerik', [
          'adi',
          'urunadi',
          'product_name',
          'name',
        ])
      : null;
    const dynaSpCol = hasDyna
      ? await this.resolveColumn(pool, 'dyna_icerik', [
          'sp_id',
          'plu',
          'stokid',
          'urunid',
        ])
      : null;

    const dynaJoin = hasDyna
      ? `
      LEFT JOIN LATERAL (
        SELECT
          dx.id,
          ${dynaAdiCol ? `dx.${dynaAdiCol}` : 'NULL::text'} as adi,
          ${dynaSpCol ? `dx.${dynaSpCol}` : 'NULL::integer'} as sp_id
        FROM dyna_icerik dx
        WHERE CAST(dx.id AS TEXT) = CAST(${ticketPluExpr} AS TEXT)
        LIMIT 1
      ) ${dynaAlias} ON TRUE`
      : `
      LEFT JOIN (SELECT NULL::integer AS id, NULL::text AS adi, NULL::integer AS sp_id) ${dynaAlias} ON FALSE`;

    const inner = `${alias}_x`;
    const conds = [
      `CAST(${inner}.plu AS TEXT) = CAST(${ticketPluExpr} AS TEXT)`,
    ];
    if (hasId) {
      conds.push(`CAST(${inner}.id AS TEXT) = CAST(${ticketPluExpr} AS TEXT)`);
    }
    if (hasKod) {
      conds.push(`CAST(${inner}.kod AS TEXT) = CAST(${ticketPluExpr} AS TEXT)`);
    }
    conds.push(
      `CAST(${inner}.plu AS TEXT) = CAST(${dynaAlias}.sp_id AS TEXT)`,
    );
    if (hasId) {
      conds.push(
        `CAST(${inner}.id AS TEXT) = CAST(${dynaAlias}.sp_id AS TEXT)`,
      );
    }

    const orderSql = `CASE
          WHEN CAST(${inner}.plu AS TEXT) = CAST(${ticketPluExpr} AS TEXT) THEN 0
          ${hasId ? `WHEN CAST(${inner}.id AS TEXT) = CAST(${ticketPluExpr} AS TEXT) THEN 1` : ''}
          WHEN CAST(${inner}.plu AS TEXT) = CAST(${dynaAlias}.sp_id AS TEXT) THEN 2
          ELSE 3
        END`;

    return `
      ${dynaJoin}
      LEFT JOIN LATERAL (
        SELECT ${inner}.*
        FROM product ${inner}
        WHERE ${conds.join('\n           OR ')}
        ORDER BY ${orderSql}
        LIMIT 1
      ) ${alias} ON TRUE
    `;
  }

  private async menuRevenueFoldParts(pool: any) {
    const canPair =
      (await this.hasTable(pool, 'dyna_menu')) &&
      (await this.hasTable(pool, 'dyna_icerik')) &&
      (await this.hasColumn(pool, 'dyna_menu', 'dmproductid')) &&
      (await this.hasColumn(pool, 'dyna_icerik', 'sp_id'));
    const hasFiyat = canPair && (await this.hasTable(pool, 'product_fiyat'));
    const fiyatPlu = hasFiyat && (await this.hasColumn(pool, 'product_fiyat', 'plu'));
    const fiyatPid = hasFiyat && (await this.hasColumn(pool, 'product_fiyat', 'p_id'));
    const productId = await this.hasColumn(pool, 'product', 'id');
    const fiyatConds: string[] = [];
    if (fiyatPid && productId) fiyatConds.push('pf.p_id = p.id');
    if (fiyatPlu) {
      fiyatConds.push('pf.plu = p.plu');
      fiyatConds.push('pf.plu = s.pluid');
    }
    const hasBastar = hasFiyat && (await this.hasColumn(pool, 'product_fiyat', 'bastar'));
    const catalogJoin =
      hasFiyat && fiyatConds.length
        ? `
        LEFT JOIN LATERAL (
          SELECT pf.fiyat as catalog_price
          FROM product_fiyat pf
          WHERE ${fiyatConds.join(' OR ')}
          ORDER BY ${hasBastar ? 'pf.bastar DESC NULLS LAST,' : ''} pf.fiyat DESC
          LIMIT 1
        ) pf ON TRUE`
        : '';
    const catalogSelect =
      hasFiyat && fiyatConds.length
        ? 'COALESCE(pf.catalog_price, 0) as catalog_price'
        : '0::numeric as catalog_price';
    const pairCtes = canPair
      ? `,
      menu_members AS (
        SELECT DISTINCT
          CAST(COALESCE(mp.plu, dm.dmproductid) AS TEXT) as menu_plu,
          CAST(i.sp_id AS TEXT) as inner_plu
        FROM dyna_menu dm
        JOIN dyna_icerik i ON i.menu_id = dm.id
        LEFT JOIN product mp ON mp.id = dm.dmproductid
        UNION
        SELECT DISTINCT
          CAST(dm.dmproductid AS TEXT),
          CAST(i.sp_id AS TEXT)
        FROM dyna_menu dm
        JOIN dyna_icerik i ON i.menu_id = dm.id
      ),
      menus AS (
        SELECT
          line_id, adsno, adtur,
          CAST(COALESCE(p_plu, pluid) AS TEXT) as menu_plu,
          miktar, tutar,
          CASE WHEN miktar > 0 THEN tutar / miktar ELSE tutar END as unit
        FROM lined
        WHERE is_menu AND tutar > 0
      ),
      inners AS (
        SELECT
          line_id, adsno, adtur,
          CAST(COALESCE(p_plu, pluid) AS TEXT) as inner_plu,
          miktar, catalog_price
        FROM lined
        WHERE NOT is_menu AND NOT is_addon AND tutar <= 0
      ),
      candidates AS (
        SELECT
          i.line_id as inner_id,
          m.line_id as menu_id,
          i.adsno,
          i.adtur,
          m.tutar as menu_tutar,
          ABS(COALESCE(m.unit, 0) - COALESCE(i.catalog_price, 0)) as dist
        FROM inners i
        JOIN menus m ON m.adsno = i.adsno AND m.adtur = i.adtur
        JOIN menu_members mb
          ON mb.menu_plu = m.menu_plu AND mb.inner_plu = i.inner_plu
      ),
      picked AS (
        SELECT adsno, adtur, inner_id, menu_id, menu_tutar
        FROM (
          SELECT c.*,
            ROW_NUMBER() OVER (PARTITION BY adsno, adtur, menu_id ORDER BY dist, inner_id) as r_menu,
            ROW_NUMBER() OVER (PARTITION BY adsno, adtur, inner_id ORDER BY dist, menu_id) as r_inner
          FROM candidates c
        ) x
        WHERE r_menu = 1 AND r_inner = 1
      ),
      matched_inner AS (
        SELECT inner_id, SUM(menu_tutar) as matched_tutar
        FROM picked
        GROUP BY inner_id
      ),
      leftover_ticket AS (
        SELECT m.adsno, m.adtur,
          COALESCE(SUM(m.tutar) FILTER (WHERE p.menu_id IS NULL), 0) as leftover
        FROM menus m
        LEFT JOIN picked p ON p.menu_id = m.line_id
        GROUP BY m.adsno, m.adtur
      ),
      unmatched_qty AS (
        SELECT i.adsno, i.adtur,
          COALESCE(SUM(GREATEST(i.miktar, 0)), 0) as qty
        FROM inners i
        LEFT JOIN matched_inner mi ON mi.inner_id = i.line_id
        WHERE mi.inner_id IS NULL
        GROUP BY i.adsno, i.adtur
      )`
      : '';
    const adjCase = canPair
      ? `CASE
            WHEN l.is_menu THEN
              CASE WHEN t.fold_lines > 0 OR t.zero_lines > 0 THEN 0 ELSE l.tutar END
            WHEN l.tutar > 0 THEN l.tutar
            WHEN mi.matched_tutar IS NOT NULL THEN mi.matched_tutar
            WHEN COALESCE(lt.leftover, 0) > 0 AND COALESCE(uq.qty, 0) > 0
                 AND l.tutar <= 0 AND NOT l.is_addon THEN
              lt.leftover * (GREATEST(l.miktar, 0) / uq.qty)
            ELSE l.tutar
          END`
      : `CASE
            WHEN l.is_menu THEN
              CASE WHEN t.fold_lines > 0 OR t.zero_lines > 0 THEN 0 ELSE l.tutar END
            WHEN t.menu_tutar > 0 AND t.fold_qty > 0 AND l.tutar <= 0 AND NOT l.is_addon THEN
              t.menu_tutar * (GREATEST(l.miktar, 0) / t.fold_qty)
            WHEN t.menu_tutar > 0 AND t.fold_qty = 0 AND t.zero_qty > 0 AND l.tutar <= 0 THEN
              t.menu_tutar * (GREATEST(l.miktar, 0) / t.zero_qty)
            ELSE l.tutar
          END`;
    const adjFrom = canPair
      ? `FROM lined l
        JOIN ticket t ON t.adsno = l.adsno AND t.adtur = l.adtur
        LEFT JOIN matched_inner mi ON mi.inner_id = l.line_id
        LEFT JOIN leftover_ticket lt ON lt.adsno = l.adsno AND lt.adtur = l.adtur
        LEFT JOIN unmatched_qty uq ON uq.adsno = l.adsno AND uq.adtur = l.adtur`
      : `FROM lined l
        JOIN ticket t ON t.adsno = l.adsno AND t.adtur = l.adtur`;
    return { catalogSelect, catalogJoin, pairCtes, adjCase, adjFrom };
  }

  /**
   * Masa kapanışında girilen bahşiş (garsontip.tiptutar).
   * Ciro/ödeme toplamına dahil değildir. Tablo yoksa 0.
   */
  private async getOrderTipAmount(pool: any, adsno: string): Promise<number> {
    const map = await this.getOrderTipAmounts(pool, [adsno]);
    return map.get(String(adsno)) || 0;
  }

  private async getOrderTipAmounts(
    pool: any,
    adsNos: Array<string | number>,
  ): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const ids = [...new Set(adsNos.map((id) => String(id)).filter(Boolean))];
    if (!ids.length) return out;
    try {
      if (!(await this.hasTable(pool, 'garsontip'))) return out;
      if (!(await this.hasColumn(pool, 'garsontip', 'tiptutar'))) return out;
      if (!(await this.hasColumn(pool, 'garsontip', 'adsno'))) return out;
      const rows = await this.db.executeQuery(
        pool,
        `
        SELECT adsno::text AS adsno,
               COALESCE(SUM(COALESCE(tiptutar, 0)), 0) AS tip_tutar
        FROM garsontip
        WHERE adsno::text = ANY($1::text[])
        GROUP BY adsno::text
      `,
        [ids],
      );
      for (const row of rows || []) {
        out.set(String(row.adsno), Number(row.tip_tutar) || 0);
      }
    } catch {
      /* tip tablosu yok / okunamadı */
    }
    return out;
  }

  private async hasTable(pool: any, table: string): Promise<boolean> {
    const rows = await this.db.executeQuery(
      pool,
      `
      SELECT 1
      FROM information_schema.tables
      WHERE lower(table_schema) = 'public'
        AND lower(table_name) = lower($1)
      LIMIT 1
    `,
      [table],
    );
    return Boolean(rows && rows.length > 0);
  }

  private async hasColumn(
    pool: any,
    table: string,
    column: string,
  ): Promise<boolean> {
    const rows = await this.db.executeQuery(
      pool,
      `
      SELECT 1 
      FROM information_schema.columns 
      WHERE lower(table_name) = lower($1) AND lower(column_name) = lower($2)
      LIMIT 1
    `,
      [table, column],
    );
    return rows && rows.length > 0;
  }

  private getPeriodWindow(
    period: string,
    closingHour: number,
    startDate?: string,
    endDate?: string,
  ) {
    const safeClosing = Number.isFinite(closingHour)
      ? Math.min(23, Math.max(0, Math.floor(closingHour)))
      : 6;
    const closingTimeStr = `${String(safeClosing).padStart(2, '0')}:00:00`;

    const isBusinessPeriod = period === 'today' || period === 'yesterday';
    if (isBusinessPeriod) {
      const biz = this.getBusinessDayDate(
        closingHour,
        period === 'today' ? 'today' : 'yesterday',
      );
      const b = new Date(`${biz}T00:00:00Z`);
      const n = new Date(b.getTime() + 24 * 60 * 60 * 1000);
      const nextDate = format(n, 'yyyy-MM-dd');
      return {
        isBusinessPeriod: true,
        closingTimeStr,
        startDateOnly: biz,
        endDateOnly: biz,
        nextDateOnly: nextDate,
        startTs: `${biz} ${closingTimeStr}`,
        endTs: `${nextDate} ${closingTimeStr}`,
      };
    }

    const { start, end } = this.getDateRange(period, closingHour, startDate, endDate);
    const startDateOnly = format(start, 'yyyy-MM-dd');
    const endDateOnly = format(end, 'yyyy-MM-dd');
    const e = new Date(`${endDateOnly}T00:00:00Z`);
    const n = new Date(e.getTime() + 24 * 60 * 60 * 1000);
    const nextDateOnly = format(n, 'yyyy-MM-dd');
    return {
      isBusinessPeriod: false,
      closingTimeStr,
      startDateOnly,
      endDateOnly,
      nextDateOnly,
      startTs: `${startDateOnly} 00:00:00`,
      endTs: `${nextDateOnly} 00:00:00`,
    };
  }

  private ensureReportAllowed(user: any, reportId: string) {
    if (!user) throw new ForbiddenException();
    if (user.is_admin) return;
    if (user.allowed_reports === null || typeof user.allowed_reports === 'undefined')
      return;
    if (Array.isArray(user.allowed_reports) && user.allowed_reports.includes(reportId))
      return;
    throw new ForbiddenException();
  }

  private unpayableAck4Filter(alias = 'a') {
    return `(
      ${alias}.ack4 ILIKE '%ODENMEZ%' OR
      ${alias}.ack4 ILIKE '%ÖDENMEZ%' OR
      ${alias}.ack4 ILIKE '%ODENEMEZ%'
    )`;
  }

  private unpayableAmountSql(alias = 'a') {
    return `COALESCE(NULLIF(${alias}.tutar, 0), COALESCE(${alias}.miktar, 0) * COALESCE(${alias}.bfiyat, 0), 0)`;
  }

  private unpayableDateFilter(period: string, _window: any, startParam = 2, endParam = 3) {
    if (period === 'all') return '';
    return ` AND a.kaptar >= $${startParam}::date AND a.kaptar < ($${endParam}::date + interval '1 day')`;
  }

  private resolveUserBranch(user: any) {
    const branchIndex = user.selected_branch || 0;
    const branch =
      user?.selected_branch_id && Array.isArray(user?.branches)
        ? user.branches.find(
            (b: any) => String(b?.id) === String(user.selected_branch_id),
          ) || user.branches[branchIndex]
        : user.branches?.[branchIndex];
    return branch || null;
  }

  private branchClosingHour(branch: any): number {
    const raw = branch?.closing_hour;
    const n = typeof raw === 'number' ? raw : parseInt(String(raw ?? ''), 10);
    if (!Number.isFinite(n)) return 6;
    return Math.min(23, Math.max(0, Math.floor(n)));
  }

  /** Is gunu baslangici, Europe/Istanbul (UTC+3) duvar saati. */
  private businessDayStartMs(closingHour: number): number {
    const safe = this.branchClosingHour({ closing_hour: closingHour });
    const biz = this.getBusinessDayDate(safe, 'today');
    const [y, m, d] = biz.split('-').map((part) => Number(part));
    return Date.UTC(y, (m || 1) - 1, d || 1, safe - 3, 0, 0, 0);
  }

  private emptyDashboardFigures() {
    const dag = () => ({
      acik_adet: 0,
      acik_toplam: 0,
      kapali_adet: 0,
      kapali_toplam: 0,
      kapali_iskonto: 0,
      toplam_adet: 0,
      toplam_tutar: 0,
      acik_yuzde: 0,
      kapali_yuzde: 0,
    });
    return {
      acik_adisyon_toplam: 0,
      kapali_adisyon_toplam: 0,
      kapali_iskonto_toplam: 0,
      iptal_toplam: 0,
      borca_atilan_toplam: 0,
      borca_atilan_adet: 0,
      odenmez_toplam: 0,
      odenmez_adet: 0,
      acik_adisyon_adet: 0,
      kapali_adisyon_adet: 0,
      iptal_adet: 0,
      kasa_raporu: {
        nakit: 0,
        kredi_karti: 0,
        yemek_karti: 0,
        diger: 0,
        toplam: 0,
      },
      dagilim: { paket: dag(), adisyon: dag(), hizli: dag() },
    };
  }

  /** Kullanicinin atali oldugu subeyi id ile getir (sube gecisinde JWT lite gecikmesine karsi). */
  private async loadAssignedBranch(userId: string, branchId: number) {
    if (!userId || !branchId) return null;
    try {
      const pool = this.db.getMainPool();
      const rows = await this.db.executeQuery(
        pool,
        `SELECT b.*,
                COALESCE(array_agg(k.kasa_no) FILTER (WHERE k.kasa_no IS NOT NULL), '{}') AS kasalar
         FROM branches b
         JOIN user_branch_assignments uba ON uba.branch_id = b.id
         LEFT JOIN branch_kasas k ON k.branch_id = b.id
         WHERE uba.user_id = $1 AND b.id = $2
         GROUP BY b.id
         LIMIT 1`,
        [userId, branchId],
      );
      return rows[0] || null;
    } catch {
      return null;
    }
  }

  async getDashboard(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
    options?: { fast?: boolean; forceLive?: boolean; branchId?: number },
  ) {
    const fast = !!options?.fast;
    const requestedBranchId = Number(options?.branchId) || 0;
    let branch = this.resolveUserBranch(user);
    if (requestedBranchId > 0) {
      let assigned = await this.loadAssignedBranch(
        String(user?.id || ''),
        requestedBranchId,
      );
      if (!assigned && user?.is_admin) {
        try {
          const pool = this.db.getMainPool();
          const rows = await this.db.executeQuery(
            pool,
            `SELECT b.*,
                    COALESCE(array_agg(k.kasa_no) FILTER (WHERE k.kasa_no IS NOT NULL), '{}') AS kasalar
             FROM branches b
             LEFT JOIN branch_kasas k ON k.branch_id = b.id
             WHERE b.id = $1
             GROUP BY b.id
             LIMIT 1`,
            [requestedBranchId],
          );
          assigned = rows?.[0] || null;
        } catch {
          assigned = null;
        }
      }
      if (!assigned || Number(assigned.id) !== requestedBranchId) {
        throw new ForbiddenException('Bu şube için yetkiniz yok');
      }
      branch = assigned;
      user = {
        ...user,
        selected_branch: 0,
        selected_branch_id: assigned.id,
        branches: [assigned],
        _branch_id: assigned.id,
      };
    }
    const branchId = Number(branch?.id) || 0;
    const cacheKey = this.cache.generateKey(
      fast ? 'dashboard_v5_fast' : 'dashboard_v5',
      user.id,
      period,
      startDate || 'none',
      endDate || 'none',
      branchId || requestedBranchId || 0,
    );
    // Fast cevap kisa cache; tam cevap daha uzun
    const cacheTTL = fast
      ? 30
      : ['today', 'yesterday'].includes(period)
        ? 90
        : 600;
    const snapPeriod =
      period === 'custom' && startDate && endDate
        ? `custom:${startDate}:${endDate}`
        : period || 'today';

    // 90 sn'den yeni kayit hemen doner. Daha eskisi subeden okunur;
    // yoksa IP'li subelerin raporu geceki satirda kalir.
    const forceLive = !!options?.forceLive;
    const SNAP_FRESH_MS = 90_000;
    let fallbackSnap: {
      payload: any;
      writtenMs: number;
      ageMs: number;
      expired: boolean;
    } | null = null;
    if (!forceLive && branchId > 0) {
      const snap = await this.db.getDashboardSnapshot(branchId, snapPeriod);
      if (snap?.payload) {
        const writtenAt = snap.updatedAt ? new Date(snap.updatedAt) : null;
        const writtenMs =
          writtenAt && !Number.isNaN(writtenAt.getTime())
            ? writtenAt.getTime()
            : NaN;
        const dayStart = this.businessDayStartMs(this.branchClosingHour(branch));
        const expired =
          snapPeriod === 'today' &&
          (!Number.isFinite(writtenMs) || writtenMs < dayStart);
        const yesterdayReady =
          snapPeriod === 'yesterday' &&
          Number.isFinite(writtenMs) &&
          writtenMs >= dayStart;
        const fresh = Number.isFinite(writtenMs) && snap.ageMs <= SNAP_FRESH_MS;
        const usable =
          snapPeriod === 'yesterday'
            ? yesterdayReady
            : snapPeriod === 'today'
              ? !expired && fresh
              : fresh;
        if (usable) {
          return {
            ...snap.payload,
            _branch_id: branchId,
            _snapshot: true,
            _snapshot_age_ms: snap.ageMs,
            _snapshot_at: new Date(writtenMs).toISOString(),
            _snapshot_stale: false,
          };
        }
        fallbackSnap = {
          payload: snap.payload,
          writtenMs,
          ageMs: snap.ageMs,
          expired,
        };
      }
    }

    if (!forceLive && !fallbackSnap) {
      const cached = await this.cache.get<Record<string, unknown>>(cacheKey);
      if (cached) {
        return { ...cached, _branch_id: branchId };
      }
    }

    const result = {
      acik_adisyon_toplam: 0,
      kapali_adisyon_toplam: 0,
      kapali_iskonto_toplam: 0,
      iptal_toplam: 0,
      borca_atilan_toplam: 0,
      borca_atilan_adet: 0,
      odenmez_toplam: 0,
      odenmez_adet: 0,
      acik_adisyon_adet: 0,
      kapali_adisyon_adet: 0,
      iptal_adet: 0,
      kasa_raporu: {
        nakit: 0,
        kredi_karti: 0,
        yemek_karti: 0,
        diger: 0,
        toplam: 0,
      },
      dagilim: {
        paket: {
          acik_adet: 0,
          acik_toplam: 0,
          kapali_adet: 0,
          kapali_toplam: 0,
          kapali_iskonto: 0,
          toplam_adet: 0,
          toplam_tutar: 0,
          acik_yuzde: 0,
          kapali_yuzde: 0,
        },
        adisyon: {
          acik_adet: 0,
          acik_toplam: 0,
          kapali_adet: 0,
          kapali_toplam: 0,
          kapali_iskonto: 0,
          toplam_adet: 0,
          toplam_tutar: 0,
          acik_yuzde: 0,
          kapali_yuzde: 0,
        },
        hizli: {
          acik_adet: 0,
          acik_toplam: 0,
          kapali_adet: 0,
          kapali_toplam: 0,
          kapali_iskonto: 0,
          toplam_adet: 0,
          toplam_tutar: 0,
          kapali_yuzde: 0,
        },
      },
    };

    let liveOk = false;
    try {
      const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
      const w = this.getPeriodWindow(period, closingHour, startDate, endDate);

      const openParams: any[] = [kasa_nos];
      let openFilter = '';
      if (period !== 'all') {
        if (period === 'today') {
          // Dashboard "acik adisyon" toplaminda halen acik olan tum masalari gostermeli.
          // Eski tarihten kalmis acik adisyonlar da bugunun dashboard toplaminda yer almali.
          openFilter = '';
        } else if (w.isBusinessPeriod) {
          openFilter = `
            AND (
              (a.actar = $2::date AND COALESCE(a.acsaat, '00:00:00') >= $4)
              OR (a.actar = $3::date AND COALESCE(a.acsaat, '00:00:00') < $4)
            )
          `;
          openParams.push(w.startDateOnly, w.nextDateOnly, w.closingTimeStr);
        } else {
          openFilter = ` AND a.actar BETWEEN $2::date AND $3::date`;
          openParams.push(w.startDateOnly, w.endDateOnly);
        }
      }

      const closedParams: any[] = [kasa_nos];
      let closedFilter = '';
      if (period !== 'all') {
        if (w.isBusinessPeriod) {
          closedFilter = ` AND o.raptar >= $2 AND o.raptar < $3`;
          closedParams.push(w.startTs, w.endTs);
        } else {
          closedFilter =
            ` AND o.raptar >= $2::date AND o.raptar < ($3::date + interval '1 day')`;
          closedParams.push(w.startDateOnly, w.endDateOnly);
        }
      }

      const debtParams: any[] = [kasa_nos];
      let debtFilter = '';
      if (period !== 'all') {
        debtFilter = ` AND h.islem_zamani >= $2 AND h.islem_zamani < $3`;
        debtParams.push(w.startTs, w.endTs);
      }

      const cancelParams: any[] = [];
      let cancelFilter = '';
      if (period !== 'all') {
        cancelFilter = ` WHERE a.tarih_saat >= $1 AND a.tarih_saat < $2`;
        cancelParams.push(w.startTs, w.endTs);
      }

      const unpayParams: any[] = [kasa_nos];
      let unpayFilter = '';
      if (period !== 'all') {
        unpayFilter = this.unpayableDateFilter(period, w);
        unpayParams.push(w.startDateOnly, w.endDateOnly);
      }

      const openQuery = `
        WITH per_ads AS (
          SELECT
            a.adsno,
            CASE
              WHEN COALESCE(a.adtur, 0) = 1 OR COALESCE(a.masano, 0) = 99999 OR COALESCE(a.sipyer, 0) = 2 THEN 'paket'
              WHEN COALESCE(a.adtur, 0) = 3 THEN 'hizli'
              ELSE 'adisyon'
            END as type,
            COALESCE(SUM(CASE WHEN COALESCE(a.sturu, 0) IN (1, 2, 4) THEN 0 ELSE COALESCE(a.tutar, 0) END), 0) as tutar
          FROM ads_acik a
          WHERE a.kasa = ANY($1) ${openFilter}
          GROUP BY a.adsno, type
        )
        SELECT
          type,
          COUNT(*)::int as adet,
          COALESCE(SUM(tutar), 0) as toplam
        FROM per_ads
        GROUP BY type
      `;

      // Hizli kapali: sadece ads_odeme (unpaid NOT EXISTS taramasi saniyeler yer)
      const closedQueryFast = `
        SELECT
          CASE
            WHEN COALESCE(o.adtur, 0) = 1 THEN 'paket'
            WHEN COALESCE(o.adtur, 0) = 3 THEN 'hizli'
            ELSE 'adisyon'
          END as type,
          COUNT(DISTINCT o.adsno)::int as adet,
          COALESCE(SUM(COALESCE(o.otutar, 0)), 0) as net_toplam,
          COALESCE(SUM(COALESCE(o.iskonto, 0)), 0) as iskonto_toplam
        FROM ads_odeme o
        WHERE o.kasa = ANY($1) ${closedFilter}
        GROUP BY 1
      `;

      const closedAdisyonFilter = period === 'all'
        ? ''
        : w.isBusinessPeriod
          ? ` AND a.raptar >= ($2::timestamp)::date AND a.raptar < ($3::timestamp)::date`
          : ` AND a.raptar >= $2::date AND a.raptar < ($3::date + interval '1 day')`;
      const closedQueryFull = `
        WITH paid AS (
          SELECT
            o.adsno,
            COALESCE(o.adtur, 0) as adtur,
            COALESCE(SUM(COALESCE(o.otutar, 0)), 0) as net_tutar,
            COALESCE(SUM(COALESCE(o.iskonto, 0)), 0) as iskonto
          FROM ads_odeme o
          WHERE o.kasa = ANY($1) ${closedFilter}
          GROUP BY o.adsno, COALESCE(o.adtur, 0)
        ),
        unpaid AS (
          SELECT
            a.adsno,
            COALESCE(a.adtur, 0) as adtur,
            COALESCE(SUM(COALESCE(a.tutar, 0)), 0) as net_tutar,
            0::float8 as iskonto
          FROM ads_adisyon a
          WHERE a.kasa = ANY($1)
            ${closedAdisyonFilter}
            AND NOT EXISTS (
              SELECT 1 FROM ads_odeme o
              WHERE o.kasa = a.kasa
                AND o.adsno = a.adsno
                AND COALESCE(o.adtur, 0) = COALESCE(a.adtur, 0)
                AND o.raptar IS NOT DISTINCT FROM a.raptar
            )
          GROUP BY a.adsno, COALESCE(a.adtur, 0)
        ),
        per_ads AS (
          SELECT * FROM paid
          UNION ALL
          SELECT * FROM unpaid
        )
        SELECT
          CASE
            WHEN adtur = 1 THEN 'paket'
            WHEN adtur = 3 THEN 'hizli'
            ELSE 'adisyon'
          END as type,
          COUNT(*)::int as adet,
          COALESCE(SUM(net_tutar), 0) as net_toplam,
          COALESCE(SUM(iskonto), 0) as iskonto_toplam
        FROM per_ads
        GROUP BY type
      `;

      const cashQuickQuery = `
        SELECT COALESCE(SUM(COALESCE(o.otutar, 0)), 0) as toplam
        FROM ads_odeme o
        WHERE o.kasa = ANY($1) ${closedFilter}
      `;

      let openAgg: any[] = [];
      let closedAgg: any[] = [];
      let debtAggRows: any[] = [];
      let cancelAggRows: any[] = [];
      let unpayAgg: any[] = [];
      let cashQuick: any[] = [{ toplam: 0 }];

      if (fast) {
        // Ilk boya: 3 sorgu (acik + kapali + kasa) — rakip uygulamaya yakin sure
        [openAgg, closedAgg, cashQuick] = await Promise.all([
          this.db.executeQuery(pool, openQuery, openParams).catch(() => []),
          this.db.executeQuery(pool, closedQueryFast, closedParams).catch(() => []),
          this.db
            .executeQuery(pool, cashQuickQuery, closedParams)
            .catch(() => [{ toplam: 0 }]),
        ]);
      } else {
        const debtQuery = `
          WITH agg AS (
            SELECT
              h.ads_no,
              MAX(h.borcu) as borc
            FROM ads_hareket h
            WHERE h.kasano = ANY($1) ${debtFilter}
            GROUP BY h.ads_no
          )
          SELECT
            COALESCE(SUM(CASE WHEN COALESCE(borc, 0) > 0 THEN COALESCE(borc, 0) ELSE 0 END), 0) as toplam,
            COALESCE(COUNT(CASE WHEN COALESCE(borc, 0) > 0 THEN 1 END), 0)::int as adet
          FROM agg
        `;
        const cancelQuery = `
          SELECT
            COALESCE(SUM(COALESCE(a.tutar, 0)), 0) as toplam,
            COALESCE(COUNT(*), 0)::int as adet
          FROM ads_iptal a
          ${cancelFilter}
        `;
        const unpayQuery = `
          SELECT
            CASE
              WHEN COALESCE(a.adtur, 0) = 1 OR COALESCE(a.masano, 0) = 99999 OR COALESCE(a.sipyer, 0) = 2 THEN 'paket'
              WHEN COALESCE(a.adtur, 0) = 3 THEN 'hizli'
              ELSE 'adisyon'
            END as type,
            COUNT(DISTINCT a.adsno)::int as adet,
            COALESCE(SUM(${this.unpayableAmountSql('a')}), 0) as toplam
          FROM ads_adisyon a
          WHERE a.kasa = ANY($1)
            AND ${this.unpayableAck4Filter('a')}
            ${unpayFilter}
          GROUP BY type
        `;
        [openAgg, closedAgg, debtAggRows, cancelAggRows, unpayAgg, cashQuick] =
          await Promise.all([
            this.db.executeQuery(pool, openQuery, openParams).catch(() => []),
            this.db.executeQuery(pool, closedQueryFast, closedParams).catch(() => []),
            this.db.executeQuery(pool, debtQuery, debtParams).catch(() => []),
            this.db.executeQuery(pool, cancelQuery, cancelParams).catch(() => []),
            this.db.executeQuery(pool, unpayQuery, unpayParams).catch(() => []),
            this.db
              .executeQuery(pool, cashQuickQuery, closedParams)
              .catch(() => [{ toplam: 0 }]),
          ]);
        // closedQueryFull bilerek kullanilmiyor: NOT EXISTS taramasi IP'de 4-6sn yiyordu
        void closedQueryFull;
      }

      const cashReport = {
        totals: {
          nakit: 0,
          kredi_karti: 0,
          yemek_karti: 0,
          diger: 0,
          toplam: Number((cashQuick as any[])?.[0]?.toplam) || 0,
        },
        rows: [],
      };

      (openAgg as any[]).forEach((r) => {
        const key = r.type;
        const g = (result.dagilim as any)[key];
        if (!g) return;
        const adet = Number(r.adet) || 0;
        const toplam = Number(r.toplam) || 0;
        result.acik_adisyon_adet += adet;
        result.acik_adisyon_toplam += toplam;
        g.acik_adet += adet;
        g.acik_toplam += toplam;
      });

      (closedAgg as any[]).forEach((r) => {
        const key = r.type;
        const g = (result.dagilim as any)[key];
        if (!g) return;
        const adet = Number(r.adet) || 0;
        const netToplam = Number(r.net_toplam) || 0;
        const iskontoToplam = Number(r.iskonto_toplam) || 0;
        result.kapali_adisyon_adet += adet;
        result.kapali_adisyon_toplam += netToplam;
        result.kapali_iskonto_toplam += iskontoToplam;
        g.kapali_adet += adet;
        g.kapali_toplam += netToplam;
        g.kapali_iskonto += iskontoToplam;
      });

      const debtAgg = (debtAggRows as any[])[0] || { toplam: 0, adet: 0 };
      result.borca_atilan_toplam = Number(debtAgg.toplam) || 0;
      result.borca_atilan_adet = Number(debtAgg.adet) || 0;

      const cancelAgg = (cancelAggRows as any[])[0] || { toplam: 0, adet: 0 };
      result.iptal_toplam = Number(cancelAgg.toplam) || 0;
      result.iptal_adet = Number(cancelAgg.adet) || 0;

      (unpayAgg as any[]).forEach((r) => {
        const key = r.type;
        const g = (result.dagilim as any)[key];
        const adet = Number(r.adet) || 0;
        const toplam = Number(r.toplam) || 0;
        result.odenmez_adet += adet;
        result.odenmez_toplam += toplam;
        if (g) {
          g.kapali_toplam = Math.max(0, g.kapali_toplam - toplam);
        }
      });
      result.kapali_adisyon_toplam = Math.max(
        0,
        result.kapali_adisyon_toplam - result.odenmez_toplam,
      );

      (['adisyon', 'paket', 'hizli'] as const).forEach((key) => {
        const g = (result.dagilim as any)[key];
        g.toplam_adet = g.acik_adet + g.kapali_adet;
        g.toplam_tutar = g.acik_toplam + g.kapali_toplam;
      });

      const totalOpen = result.acik_adisyon_toplam || 0;
      const totalClosed = result.kapali_adisyon_toplam || 0;

      (['adisyon', 'paket'] as const).forEach((key) => {
        const g = (result.dagilim as any)[key];
        g.acik_yuzde =
          totalOpen > 0 && g.acik_toplam > 0
            ? Math.round((g.acik_toplam / totalOpen) * 100)
            : 0;
      });

      (['adisyon', 'paket', 'hizli'] as const).forEach((key) => {
        const g = (result.dagilim as any)[key];
        g.kapali_yuzde =
          totalClosed > 0 && g.kapali_toplam > 0
            ? Math.round((g.kapali_toplam / totalClosed) * 100)
            : 0;
      });

      if (cashReport && cashReport.totals) {
        result.kasa_raporu = {
          nakit: cashReport.totals.nakit || 0,
          kredi_karti: cashReport.totals.kredi_karti || 0,
          yemek_karti: cashReport.totals.yemek_karti || 0,
          diger: cashReport.totals.diger || 0,
          toplam: cashReport.totals.toplam || 0,
        };
      }
      liveOk = true;
    } catch {}

    if (!liveOk) {
      if (fallbackSnap) {
        const when = Number.isFinite(fallbackSnap.writtenMs)
          ? new Date(fallbackSnap.writtenMs).toISOString()
          : undefined;
        return {
          ...(fallbackSnap.expired
            ? this.emptyDashboardFigures()
            : fallbackSnap.payload),
          _branch_id: branchId,
          _snapshot: true,
          _snapshot_expired: fallbackSnap.expired || undefined,
          _snapshot_age_ms: fallbackSnap.ageMs,
          _snapshot_at: when,
          _snapshot_stale: true,
        };
      }
      return {
        ...result,
        _branch_id: branchId,
        _snapshot_at: new Date().toISOString(),
      };
    }

    await this.cache.set(cacheKey, result, cacheTTL);
    if (branchId > 0) {
      await this.db.saveDashboardSnapshot(branchId, snapPeriod, result);
    }
    return {
      ...result,
      _branch_id: branchId,
      _snapshot_at: new Date().toISOString(),
    };
  }

  async warmDashboardSnapshots(limit = 15) {
    const pool = this.db.getMainPool();
    const rows = await this.db.executeQuery(
      pool,
      `SELECT id FROM branches ORDER BY id DESC LIMIT $1`,
      [limit],
    );
    const results: any[] = [];
    for (const row of rows) {
      const id = Number(row.id);
      try {
        const started = Date.now();
        await this.refreshDashboardSnapshotForBranch(id, 'today');
        results.push({ id, ok: true, ms: Date.now() - started });
      } catch (e: any) {
        results.push({ id, ok: false, error: e?.message || String(e) });
      }
    }
    return { warmed: results.length, results };
  }

  /** Kullanicinin subelerini arka planda isit (login / warm-mine). */
  async warmUserBranches(user: any, limit = 8) {
    const branches = Array.isArray(user?.branches) ? user.branches : [];
    const sel = Math.max(0, Number(user?.selected_branch) || 0);
    // Secili sube once — sonra digerleri
    const ordered = [...branches.slice(sel), ...branches.slice(0, sel)];
    const ids = ordered
      .map((b: any) => Number(b?.id))
      .filter((id: number) => id > 0)
      .slice(0, limit);
    return this.warmBranchIds(ids);
  }

  /** JWT lite tek sube getirdigi icin email'den full liste coz. */
  async warmUserBranchesFromEmail(email?: string, limit = 8) {
    if (!email) return { warmed: 0, results: [] };
    const pool = this.db.getMainPool();
    const urows = await this.db.executeQuery(
      pool,
      `SELECT id, selected_branch FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email],
    );
    const u = urows[0];
    if (!u) return { warmed: 0, results: [] };
    await this.db.ensureUserBranchAssignmentsSchema();
    const brows = await this.db.executeQuery(
      pool,
      `SELECT b.id
       FROM branches b
       JOIN user_branch_assignments uba ON uba.branch_id = b.id
       WHERE uba.user_id = $1
       ORDER BY uba.created_at ASC, b.id ASC`,
      [u.id],
    );
    const sel = Math.max(0, Number(u.selected_branch) || 0);
    const ids = brows.map((b: any) => Number(b.id)).filter((id: number) => id > 0);
    const ordered = [...ids.slice(sel), ...ids.slice(0, sel)].slice(0, limit);
    return this.warmBranchIds(ordered);
  }

  private async warmBranchIds(ids: number[]) {
    const results: any[] = [];
    for (const id of ids) {
      try {
        const existing = await this.db.getDashboardSnapshot(id, 'today');
        // 3 dk'dan taze ise atla
        if (existing?.payload && existing.ageMs < 3 * 60 * 1000) {
          results.push({ id, ok: true, skipped: true, ageMs: existing.ageMs });
          continue;
        }
        const started = Date.now();
        await this.refreshDashboardSnapshotForBranch(id, 'today');
        results.push({ id, ok: true, ms: Date.now() - started });
      } catch (e: any) {
        results.push({ id, ok: false, error: e?.message || String(e) });
      }
    }
    return { warmed: results.length, results };
  }

  /** Cron / agent: snapshot'i canli hesaplayip buluta yazar. */
  async refreshDashboardSnapshotForBranch(
    branchId: number,
    period = 'today',
  ) {
    const pool = this.db.getMainPool();
    const rows = await this.db.executeQuery(
      pool,
      `SELECT b.*,
              COALESCE(array_agg(k.kasa_no) FILTER (WHERE k.kasa_no IS NOT NULL), '{}') AS kasalar
       FROM branches b
       LEFT JOIN branch_kasas k ON k.branch_id = b.id
       WHERE b.id = $1
       GROUP BY b.id`,
      [branchId],
    );
    const branch = rows[0];
    if (!branch) return null;
    const fakeUser = {
      id: branch.user_id || `warm-${branchId}`,
      selected_branch: 0,
      selected_branch_id: branchId,
      branches: [branch],
    };
    // Eski snapshot'i SILME — concurrent istekler stale snap ile hizli kalsin
    return this.getDashboard(fakeUser, period, undefined, undefined, {
      fast: true,
      forceLive: true,
    });
  }

  async getSalesChart(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );

    // raptar (rapor tarihi) kullanarak sorgula - gün dönüm saatine göre doğru filtreleme
    const startDateOnly = format(start, 'yyyy-MM-dd');
    const endDateOnly = format(end, 'yyyy-MM-dd');

    const baseQuery = `
      SELECT 
          raptar as tarih,
          SUM(COALESCE(tutar, 0)) as toplam
      FROM ads_adisyon
      WHERE raptar >= $1::date AND raptar <= $2::date
    `;

    const primaryQuery = `
      ${baseQuery} AND kasa = ANY($3)
      GROUP BY raptar
      ORDER BY raptar
    `;

    let rows = await this.db.executeQuery(pool, primaryQuery, [
      startDateOnly,
      endDateOnly,
      kasa_nos,
    ]);

    if (!rows || rows.length === 0) {
      const fallbackQuery = `
        ${baseQuery}
        GROUP BY raptar
        ORDER BY raptar
      `;
      rows = await this.db.executeQuery(pool, fallbackQuery, [
        startDateOnly,
        endDateOnly,
      ]);
    }

    return rows.map((row) => ({
      tarih: format(row.tarih, 'yyyy-MM-dd'),
      toplam: parseFloat(row.toplam),
    }));
  }

  async getPaymentTypes(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const w = this.getPeriodWindow(period, closingHour, startDate, endDate);

    const params: any[] = [kasa_nos];
    let dateFilter = '';
    if (period !== 'all') {
      if (w.isBusinessPeriod) {
        dateFilter = ` AND o.raptar >= $2 AND o.raptar < $3`;
        params.push(w.startTs, w.endTs);
      } else {
        dateFilter =
          ` AND o.raptar >= $2::date AND o.raptar < ($3::date + interval '1 day')`;
        params.push(w.startDateOnly, w.endDateOnly);
      }
    }

    const query = `
      WITH filtered AS (
        SELECT
          o.adsno,
          COALESCE(o.adtur, 0) as adtur,
          o.otip,
          COALESCE(o.otutar, 0) as otutar
        FROM ads_odeme o
        WHERE o.kasa = ANY($1)${dateFilter}
      )
      SELECT
          COALESCE(od.odmname, 'Tanımsız') as payment_name,
          COALESCE(SUM(f.otutar), 0) as total,
          COUNT(DISTINCT (f.adsno, f.adtur)) as count,
          f.otip as otip,
          (SELECT COUNT(DISTINCT (adsno, adtur)) FROM filtered) as overall_count
      FROM filtered f
      LEFT JOIN ads_odmsekli od ON f.otip = od.odmno
      GROUP BY f.otip, od.odmname
      ORDER BY total DESC
    `;

    const rows = await this.db.executeQuery(pool, query, params);
    return rows.map((row) => ({
      payment_name: row.payment_name,
      total: parseFloat(row.total),
      count: parseInt(row.count),
      otip: row.otip,
      overall_count: parseInt(row.overall_count),
    }));
  }

  async getPaymentTypeOrders(
    user: any,
    period: string,
    otip?: string,
    startDate?: string,
    endDate?: string,
    page: number = 1,
    limit: number = 20,
    multiOnly: boolean = false,
  ) {
    this.ensureReportAllowed(user, 'payment_types_detail');
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const w = this.getPeriodWindow(period, closingHour, startDate, endDate);

    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const safeLimit =
      Number.isFinite(limit) && limit > 0 ? Math.min(100, Math.floor(limit)) : 20;
    const offset = (safePage - 1) * safeLimit;

    const params: any[] = [kasa_nos];
    let dateFilter = '';
    if (period !== 'all') {
      if (w.isBusinessPeriod) {
        dateFilter = ` AND o.raptar >= $2 AND o.raptar < $3`;
        params.push(w.startTs, w.endTs);
      } else {
        dateFilter =
          ` AND o.raptar >= $2::date AND o.raptar < ($3::date + interval '1 day')`;
        params.push(w.startDateOnly, w.endDateOnly);
      }
    }

    const parsedOtip =
      typeof otip === 'string' && otip !== '' && otip !== 'null'
        ? parseInt(otip, 10)
        : null;
    const otipFilter =
      Number.isFinite(parsedOtip) && parsedOtip !== null
        ? ` AND o.otip = $${params.length + 1}`
        : '';
    if (otipFilter) params.push(parsedOtip);

    const multiIndex = params.length + 1;
    const countQuery = `
      WITH pay_filtered AS (
        SELECT
          o.adsno,
          COALESCE(o.adtur, 0) as adtur
        FROM ads_odeme o
        WHERE o.kasa = ANY($1)${dateFilter}${otipFilter}
        GROUP BY o.adsno, COALESCE(o.adtur, 0)
      ),
      adisyon_meta AS (
        SELECT
          a.adsno,
          COALESCE(a.adtur, 0) as adtur,
          COUNT(DISTINCT a.pluid) FILTER (WHERE a.pluid IS NOT NULL) as item_count
        FROM ads_adisyon a
        INNER JOIN pay_filtered pf ON pf.adsno = a.adsno AND pf.adtur = COALESCE(a.adtur, 0)
        WHERE a.kasa = ANY($1)
        GROUP BY a.adsno, COALESCE(a.adtur, 0)
      )
      SELECT COUNT(*)::int as total
      FROM pay_filtered pf
      LEFT JOIN adisyon_meta m ON m.adsno = pf.adsno AND m.adtur = pf.adtur
      WHERE ($${multiIndex}::boolean = false OR COALESCE(m.item_count, 0) > 1)
    `;
    const countRows = await this.db.executeQuery(pool, countQuery, [
      ...params,
      multiOnly,
    ]);
    const total = Number(countRows?.[0]?.total) || 0;
    const total_pages = Math.max(1, Math.ceil(total / safeLimit));

    const limitIndex = multiIndex + 1;
    const offsetIndex = multiIndex + 2;

    const query = `
      WITH pay_filtered AS (
        SELECT
          o.adsno,
          COALESCE(o.adtur, 0) as adtur,
          MAX(o.raptar) as raptar,
          COALESCE(SUM(COALESCE(o.otutar, 0)), 0) as tutar
        FROM ads_odeme o
        WHERE o.kasa = ANY($1)${dateFilter}${otipFilter}
        GROUP BY o.adsno, COALESCE(o.adtur, 0)
      ),
      pay_all AS (
        SELECT
          o.adsno,
          COALESCE(o.adtur, 0) as adtur,
          COALESCE(SUM(COALESCE(o.otutar, 0)), 0) as order_total,
          COALESCE(SUM(COALESCE(o.iskonto, 0)), 0) as iskonto
        FROM ads_odeme o
        WHERE o.kasa = ANY($1)${dateFilter}
        GROUP BY o.adsno, COALESCE(o.adtur, 0)
      ),
      adisyon_meta AS (
        SELECT
          a.adsno,
          COALESCE(a.adtur, 0) as adtur,
          MAX(COALESCE(a.masano, 0)) as masa_no,
          MAX(CAST(COALESCE(a.sipyer, 0) AS INTEGER)) as sipyer,
          MAX(a.acsaat) as acilis_saati,
          MAX(a.kapsaat) as kapanis_saati,
          COUNT(DISTINCT a.pluid) FILTER (WHERE a.pluid IS NOT NULL) as item_count,
          MAX(a.garsonno) as garsonno
        FROM ads_adisyon a
        INNER JOIN pay_filtered pf ON pf.adsno = a.adsno AND pf.adtur = COALESCE(a.adtur, 0)
        WHERE a.kasa = ANY($1)
        GROUP BY a.adsno, COALESCE(a.adtur, 0)
      )
      SELECT
        pf.adsno,
        pf.adtur,
        pf.raptar as tarih,
        m.masa_no,
        m.sipyer,
        m.acilis_saati,
        m.kapanis_saati,
        pf.tutar,
        COALESCE(pa.iskonto, 0) as iskonto,
        COALESCE(pa.order_total, pf.tutar) as order_total,
        COALESCE(m.item_count, 0)::int as item_count,
        per.adi as garson_adi
      FROM pay_filtered pf
      LEFT JOIN pay_all pa ON pa.adsno = pf.adsno AND pa.adtur = pf.adtur
      LEFT JOIN adisyon_meta m ON m.adsno = pf.adsno AND m.adtur = pf.adtur
      LEFT JOIN personel per ON m.garsonno = per.id
      WHERE ($${multiIndex}::boolean = false OR COALESCE(m.item_count, 0) > 1)
      ORDER BY pf.raptar DESC, pf.adsno DESC
      LIMIT $${limitIndex} OFFSET $${offsetIndex}
    `;
    const rows = await this.db.executeQuery(pool, query, [
      ...params,
      multiOnly,
      safeLimit,
      offset,
    ]);

    return { data: rows, page: safePage, limit: safeLimit, total, total_pages };
  }

  async getPaymentTypeItems(
    user: any,
    period: string,
    otip?: string,
    startDate?: string,
    endDate?: string,
    page: number = 1,
    limit: number = 50,
    multiOnly: boolean = false,
  ) {
    this.ensureReportAllowed(user, 'payment_types_detail');
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const w = this.getPeriodWindow(period, closingHour, startDate, endDate);

    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const safeLimit =
      Number.isFinite(limit) && limit > 0 ? Math.min(200, Math.floor(limit)) : 50;
    const offset = (safePage - 1) * safeLimit;

    const params: any[] = [kasa_nos];
    let dateFilter = '';
    if (period !== 'all') {
      if (w.isBusinessPeriod) {
        dateFilter = ` AND o.raptar >= $2 AND o.raptar < $3`;
        params.push(w.startTs, w.endTs);
      } else {
        dateFilter =
          ` AND o.raptar >= $2::date AND o.raptar < ($3::date + interval '1 day')`;
        params.push(w.startDateOnly, w.endDateOnly);
      }
    }

    const parsedOtip =
      typeof otip === 'string' && otip !== '' && otip !== 'null'
        ? parseInt(otip, 10)
        : null;
    const otipFilter =
      Number.isFinite(parsedOtip) && parsedOtip !== null
        ? ` AND o.otip = $${params.length + 1}`
        : '';
    if (otipFilter) params.push(parsedOtip);

    const multiIndex = params.length + 1;
    const limitIndex = multiIndex + 1;
    const offsetIndex = multiIndex + 2;
    const productJoin = await this.productJoinOnTicketPlu(
      pool,
      'a.pluid',
      'p',
      'di',
    );
    const nameSql = this.ticketResolvedNameSql('a.pluid');
    const pluSql = this.ticketResolvedPluSql('a.pluid');

    const countQuery = `
      WITH pay_filtered AS (
        SELECT
          o.adsno,
          COALESCE(o.adtur, 0) as adtur,
          MAX(o.raptar) as raptar
        FROM ads_odeme o
        WHERE o.kasa = ANY($1)${dateFilter}${otipFilter}
        GROUP BY o.adsno, COALESCE(o.adtur, 0)
      ),
      adisyon_meta AS (
        SELECT
          a.adsno,
          COALESCE(a.adtur, 0) as adtur,
          COUNT(DISTINCT a.pluid) FILTER (WHERE a.pluid IS NOT NULL) as item_count
        FROM ads_adisyon a
        INNER JOIN pay_filtered pf ON pf.adsno = a.adsno AND pf.adtur = COALESCE(a.adtur, 0)
        WHERE a.kasa = ANY($1)
        GROUP BY a.adsno, COALESCE(a.adtur, 0)
      )
      SELECT COUNT(*)::int as total
      FROM ads_adisyon a
      INNER JOIN pay_filtered pf ON pf.adsno = a.adsno AND pf.adtur = COALESCE(a.adtur, 0)
      LEFT JOIN adisyon_meta m ON m.adsno = a.adsno AND m.adtur = COALESCE(a.adtur, 0)
      WHERE a.kasa = ANY($1)
        AND a.pluid IS NOT NULL
        AND ($${multiIndex}::boolean = false OR COALESCE(m.item_count, 0) > 1)
    `;
    const countRows = await this.db.executeQuery(pool, countQuery, [
      ...params,
      multiOnly,
    ]);
    const total = Number(countRows?.[0]?.total) || 0;
    const total_pages = Math.max(1, Math.ceil(total / safeLimit));

    const query = `
      WITH pay_filtered AS (
        SELECT
          o.adsno,
          COALESCE(o.adtur, 0) as adtur,
          MAX(o.raptar) as raptar
        FROM ads_odeme o
        WHERE o.kasa = ANY($1)${dateFilter}${otipFilter}
        GROUP BY o.adsno, COALESCE(o.adtur, 0)
      ),
      adisyon_meta AS (
        SELECT
          a.adsno,
          COALESCE(a.adtur, 0) as adtur,
          MAX(COALESCE(a.masano, 0)) as masa_no,
          MAX(CAST(COALESCE(a.sipyer, 0) AS INTEGER)) as sipyer,
          COUNT(DISTINCT a.pluid) FILTER (WHERE a.pluid IS NOT NULL) as item_count
        FROM ads_adisyon a
        INNER JOIN pay_filtered pf ON pf.adsno = a.adsno AND pf.adtur = COALESCE(a.adtur, 0)
        WHERE a.kasa = ANY($1)
        GROUP BY a.adsno, COALESCE(a.adtur, 0)
      )
      SELECT
        a.adsno,
        COALESCE(a.adtur, 0) as adtur,
        pf.raptar as tarih,
        m.masa_no,
        m.sipyer,
        ${nameSql} as product_name,
        ${pluSql} as pluid,
        COALESCE(a.miktar, 1) as miktar,
        COALESCE(a.bfiyat, 0) as bfiyat,
        COALESCE(a.tutar, 0) as tutar,
        COALESCE(m.item_count, 0)::int as item_count
      FROM ads_adisyon a
      INNER JOIN pay_filtered pf ON pf.adsno = a.adsno AND pf.adtur = COALESCE(a.adtur, 0)
      LEFT JOIN adisyon_meta m ON m.adsno = a.adsno AND m.adtur = COALESCE(a.adtur, 0)
      ${productJoin}
      WHERE a.kasa = ANY($1)
        AND a.pluid IS NOT NULL
        AND ($${multiIndex}::boolean = false OR COALESCE(m.item_count, 0) > 1)
      ORDER BY pf.raptar DESC, a.adsno DESC
      LIMIT $${limitIndex} OFFSET $${offsetIndex}
    `;
    const rows = await this.db.executeQuery(pool, query, [
      ...params,
      multiOnly,
      safeLimit,
      offset,
    ]);

    return { data: rows, page: safePage, limit: safeLimit, total, total_pages };
  }

  async getCourierTracking(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );

    let startDateOnly = format(start, 'yyyy-MM-dd');
    let endDateOnly = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      startDateOnly = biz;
      endDateOnly = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      startDateOnly = biz;
      endDateOnly = biz;
    }

    // Açık siparişler - actar kullan
    const openQuery = `
      SELECT DISTINCT
          a.adsno,
          per.adi as kurye,
          a.gidsaat as cikis,
          a.donsaat as donus,
          a.actar as tarih,
          'open' as status
      FROM ads_acik a
      LEFT JOIN personel per ON a.garsonno = per.id
      WHERE a.kasa = ANY($1::int[])
        AND (COALESCE(a.adtur, 0) = 1 OR a.masano = 99999)
        AND a.actar >= $2::date AND a.actar <= $3::date
    `;
    const openRows = await this.db.executeQuery(pool, openQuery, [
      kasa_nos,
      startDateOnly,
      endDateOnly,
    ]);

    // Kapalı siparişler - raptar kullan
    const closedQuery = `
      SELECT DISTINCT
          a.adsno,
          per.adi as kurye,
          a.motcikis as cikis,
          a.stopsaat as donus,
          a.raptar as tarih,
          a.sipsaat as sipsaat,
          a.stoptar as stoptar,
          'closed' as status
      FROM ads_adisyon a
      LEFT JOIN personel per ON a.garsonno = per.id
      WHERE a.kasa = ANY($1::int[])
        AND (COALESCE(a.adtur, 0) = 1 OR a.masano = 99999)
        AND a.raptar >= $2::date AND a.raptar <= $3::date
    `;
    const closedRows = await this.db.executeQuery(pool, closedQuery, [
      kasa_nos,
      startDateOnly,
      endDateOnly,
    ]);

    const results = [...openRows, ...closedRows];
    results.sort((a, b) => {
      const da = new Date(a.tarih);
      const db = new Date(b.tarih);
      return db.getTime() - da.getTime();
    });
    if (results.length > 0) return results;

    // Fallback sorgular
    const fbOpenQuery = `
      SELECT DISTINCT
          a.adsno,
          per.adi as kurye,
          a.gidsaat as cikis,
          a.donsaat as donus,
          a.actar as tarih,
          'open' as status
      FROM ads_acik a
      LEFT JOIN personel per ON a.garsonno = per.id
      WHERE a.kasa = ANY($1::int[])
        AND (COALESCE(a.adtur, 0) = 1 OR a.masano = 99999)
      ORDER BY a.actar DESC
      LIMIT 100
    `;
    const fbClosedQuery = `
      SELECT DISTINCT
          a.adsno,
          per.adi as kurye,
          a.motcikis as cikis,
          a.stopsaat as donus,
          a.raptar as tarih,
          a.sipsaat as sipsaat,
          a.stoptar as stoptar,
          'closed' as status
      FROM ads_adisyon a
      LEFT JOIN personel per ON a.garsonno = per.id
      WHERE a.kasa = ANY($1::int[])
        AND (COALESCE(a.adtur, 0) = 1 OR a.masano = 99999)
      ORDER BY a.raptar DESC
      LIMIT 100
    `;
    const fbOpen = await this.db.executeQuery(pool, fbOpenQuery, [kasa_nos]);
    const fbClosed = await this.db.executeQuery(pool, fbClosedQuery, [
      kasa_nos,
    ]);
    const fbRes = [...fbOpen, ...fbClosed];
    fbRes.sort(
      (a, b) => new Date(b.tarih).getTime() - new Date(a.tarih).getTime(),
    );
    return fbRes;
  }

  async getCancelledItems(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );

    let startDateOnly = format(start, 'yyyy-MM-dd');
    let endDateOnly = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      startDateOnly = biz;
      endDateOnly = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      startDateOnly = biz;
      endDateOnly = biz;
    }

    const productJoin = await this.productJoinOnTicketPlu(pool, 'a.pluid', 'p', 'di');
    const nameSql = this.ticketResolvedNameSql('a.pluid');

    // Open - actar kullan
    const openQuery = `
      SELECT 
          ${nameSql} as product_name,
          COALESCE(a.miktar, 0) as quantity,
          a.ack1 as reason,
          a.actar as date,
          a.adsno as order_id,
          a.adtur as adtur,
          per.adi as waiter_name,
          CASE a.sturu WHEN 1 THEN 'ikram' WHEN 2 THEN 'iade' WHEN 4 THEN 'iptal' ELSE 'diğer' END as type,
          'open' as status
      FROM ads_acik a
      ${productJoin}
      LEFT JOIN personel per ON a.garsonno = per.id
      WHERE a.actar >= $1::date AND a.actar <= $2::date AND a.kasa = ANY($3) AND a.sturu IN (1,2,4)
    `;
    const openRows = await this.db.executeQuery(pool, openQuery, [
      startDateOnly,
      endDateOnly,
      kasa_nos,
    ]);

    // Closed - raptar kullan
    const closedQuery = `
      SELECT 
          ${nameSql} as product_name,
          COALESCE(a.miktar, 0) as quantity,
          a.ack1 as reason,
          a.raptar as date,
          a.adsno as order_id,
          a.adtur as adtur,
          per.adi as waiter_name,
          CASE a.sturu WHEN 1 THEN 'ikram' WHEN 2 THEN 'iade' WHEN 4 THEN 'iptal' ELSE 'diğer' END as type,
          'closed' as status
      FROM ads_adisyon a
      ${productJoin}
      LEFT JOIN personel per ON a.garsonno = per.id
      WHERE a.raptar >= $1::date AND a.raptar <= $2::date AND a.kasa = ANY($3) AND a.sturu IN (1,2,4)
    `;
    const closedRows = await this.db.executeQuery(pool, closedQuery, [
      startDateOnly,
      endDateOnly,
      kasa_nos,
    ]);

    const results = [...openRows, ...closedRows];
    results.sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
    return results.slice(0, 200);
  }

  async getUnsoldCancels(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );
    let dStart = format(start, 'yyyy-MM-dd HH:mm:ss');
    let dEnd = format(end, 'yyyy-MM-dd HH:mm:ss');
    if (period === 'today' || period === 'yesterday') {
      const biz =
        period === 'today'
          ? this.getBusinessDayDate(closingHour, 'today')
          : this.getBusinessDayDate(closingHour, 'yesterday');
      const b = new Date(`${biz}T00:00:00Z`);
      const n = new Date(b.getTime() + 24 * 60 * 60 * 1000);
      dStart = `${biz} 00:00:00`;
      dEnd = `${format(n, 'yyyy-MM-dd')} 00:00:00`;
    }
    const query = `
      SELECT 
        COALESCE(a.urun_adi, 'Ürün') as urun_adi,
        a.tarih_saat,
        a.pers_id,
        per.adi as personel_adi,
        COALESCE(a.miktar, 0) as miktar,
        COALESCE(a.tutar, 0) as tutar
      FROM ads_iptal a
      LEFT JOIN personel per ON a.pers_id = per.id
      WHERE a.tarih_saat >= $1 AND a.tarih_saat < $2
      ORDER BY a.tarih_saat DESC
    `;
    const rows = await this.db.executeQuery(pool, query, [dStart, dEnd]);
    return rows.map((r: any) => ({
      urun_adi: r.urun_adi,
      tarih: format(r.tarih_saat, 'yyyy-MM-dd'),
      saat: format(r.tarih_saat, 'HH:mm'),
      pers_id: r.pers_id,
      personel_adi: r.personel_adi,
      miktar: parseFloat(r.miktar),
      tutar: parseFloat(r.tutar),
    }));
  }

  async getPerformance(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, kasa_no, kasa_nos, closingHour } =
      await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );

    let startDateOnly = format(start, 'yyyy-MM-dd');
    let endDateOnly = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      startDateOnly = biz;
      endDateOnly = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      startDateOnly = biz;
      endDateOnly = biz;
    }

    console.log(
      `[getPerformance] period=${period}, startDateOnly=${startDateOnly}, endDateOnly=${endDateOnly}`,
    );

    // Totals - raptar kullan
    const totalsQuery = `
      SELECT 
          COALESCE(SUM(o.otutar), 0) as total_sales,
          COUNT(DISTINCT o.adsno) as orders_count,
          COALESCE(SUM(o.iskonto), 0) as total_discount
      FROM ads_odeme o
      WHERE o.raptar >= $1::date AND o.raptar < ($2::date + interval '1 day') AND o.kasa = ANY($3)
    `;
    const totalsRows = await this.db.executeQuery(pool, totalsQuery, [
      startDateOnly,
      endDateOnly,
      kasa_nos,
    ]);
    const totals = totalsRows[0] || {
      total_sales: 0,
      orders_count: 0,
      total_discount: 0,
    };
    const avg_ticket =
      parseFloat(totals.total_sales) /
      Math.max(1, parseInt(totals.orders_count));

    // Duration - raptar kullan
    const durationQuery = `
      SELECT 
          a.adsno,
          MAX(a.acsaat) as acilis_saati,
          MAX(a.kapsaat) as kapanis_saati,
          MAX(a.raptar) as tarih
      FROM ads_adisyon a
      WHERE a.raptar >= $1::date AND a.raptar < ($2::date + interval '1 day') AND a.kasa = ANY($3)
      GROUP BY a.adsno
    `;
    const durations = await this.db.executeQuery(pool, durationQuery, [
      startDateOnly,
      endDateOnly,
      kasa_nos,
    ]);

    let totalMinutes = 0;
    let over60 = 0;

    durations.forEach((row) => {
      try {
        if (row.acilis_saati && row.kapanis_saati) {
          const s = row.acilis_saati.split(':');
          const e = row.kapanis_saati.split(':');
          const startMins = parseInt(s[0]) * 60 + parseInt(s[1]);
          const endMins = parseInt(e[0]) * 60 + parseInt(e[1]);
          let diff = endMins - startMins;
          if (diff < 0) diff += 24 * 60; // Cross midnight

          totalMinutes += diff;
          if (diff > 60) over60++;
        }
      } catch {}
    });

    const avg_duration =
      durations.length > 0 ? totalMinutes / durations.length : 0;

    // Waiters - raptar kullan
    const waitersQuery = `
      SELECT 
          a.garsonno,
          MAX(per.adi) as waiter_name,
          COUNT(DISTINCT a.adsno) as orders,
          COALESCE(SUM(o.otutar), 0) as total
      FROM ads_adisyon a
      LEFT JOIN personel per ON a.garsonno = per.id
      LEFT JOIN ads_odeme o ON a.adsno = o.adsno AND a.adtur = o.adtur AND o.kasa = ANY($1)
      WHERE a.raptar >= $2::date AND a.raptar < ($3::date + interval '1 day') AND a.kasa = ANY($4)
      GROUP BY a.garsonno
      ORDER BY total DESC
      LIMIT 10
    `;
    const waiters = await this.db.executeQuery(pool, waitersQuery, [
      kasa_nos,
      startDateOnly,
      endDateOnly,
      kasa_nos,
    ]);

    // Products - raptar kullan
    const productJoin = await this.productJoinOnTicketPlu(pool, 'a.pluid', 'p', 'di');
    const nameSql = this.ticketResolvedNameSql('a.pluid');
    const pluSql = this.ticketResolvedPluSql('a.pluid');
    const productsQuery = `
      SELECT 
          MAX(${nameSql}) as product_name,
          COALESCE(SUM(a.miktar), 0) as quantity,
          COALESCE(SUM(a.tutar), 0) as total
      FROM ads_adisyon a
      ${productJoin}
      WHERE a.raptar >= $1::date AND a.raptar < ($2::date + interval '1 day') AND a.kasa = ANY($3)
      GROUP BY ${pluSql}
      ORDER BY total DESC
      LIMIT 10
    `;
    const products = await this.db.executeQuery(pool, productsQuery, [
      startDateOnly,
      endDateOnly,
      kasa_nos,
    ]);

    // Groups - raptar kullan
    const groupsQuery = `
      SELECT 
          pg.adi as group_name,
          COALESCE(SUM(a.miktar), 0) as quantity,
          COALESCE(SUM(a.tutar), 0) as total
      FROM ads_adisyon a
      ${productJoin}
      LEFT JOIN product_group pg ON p.tip = pg.id
      WHERE a.raptar >= $1::date AND a.raptar < ($2::date + interval '1 day') AND a.kasa = ANY($3)
      GROUP BY pg.adi
      ORDER BY total DESC
      LIMIT 10
    `;
    const groups = await this.db.executeQuery(pool, groupsQuery, [
      startDateOnly,
      endDateOnly,
      kasa_nos,
    ]);

    const branchIndex = user.selected_branch || 0;
    const branchName = user.branches[branchIndex]?.name || '';

    return {
      branch: { name: branchName, kasa_no, kasa_nos },
      period: { start: startDateOnly, end: endDateOnly },
      totals: {
        total_sales: parseFloat(totals.total_sales),
        orders_count: parseInt(totals.orders_count),
        avg_ticket: avg_ticket,
        avg_duration_minutes: avg_duration,
        over60_count: over60,
        total_discount: parseFloat(totals.total_discount),
      },
      waiters,
      products,
      groups,
    };
  }

  async getProductSales(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
    groupId?: number,
    groupIds?: number[],
    plu?: number,
    byKasa = false,
    sharedGroupIds?: number[],
    /** Tum subelere eslenmis gruplar; tip bu listede yoksa / null ise tanimsiz sayilir */
    knownGroupIds?: number[],
    /** Diger subelerin ozel (ortak olmayan) gruplari — cift sayimi onlemek icin */
    rivalGroupIds?: number[],
    /** Sadece icecek fişlerinde bu subeye yazilacak kasa nolari */
    fallbackKasaNos?: number[],
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );

    let startDateOnly = format(start, 'yyyy-MM-dd');
    let endDateOnly = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      startDateOnly = biz;
      endDateOnly = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      startDateOnly = biz;
      endDateOnly = biz;
    }

    const includeOpen = period === 'today';
    const useArray = Array.isArray(groupIds) && groupIds.length > 0;
    const usePlu = typeof plu === 'number' && !isNaN(plu);
    const menuFlagExpr = await this.dynamicMenuFlagSql(pool, 'p');
    const fold = await this.menuRevenueFoldParts(pool);
    const productJoin = await this.productJoinOnTicketPlu(
      pool,
      's.pluid',
      'p',
      'di',
    );

    const productNameCols: string[] = [];
    for (const col of [
      'product_name',
      'urun_adi',
      'urunadi',
      'stokadi',
      'adi',
      'name',
    ]) {
      if (await this.hasColumn(pool, 'product', col)) {
        productNameCols.push(this.meaningfulNameSql(`p.${col}`, 's.pluid'));
      }
    }
    const closedLineNameCol = await this.resolveColumn(pool, 'ads_adisyon', [
      'urunadi',
      'urun_adi',
      'product_name',
      'stokadi',
      'adi',
    ]);
    const closedLineGroupCol = await this.resolveColumn(pool, 'ads_adisyon', [
      'grup2',
      'grup',
    ]);
    const openLineNameCol = includeOpen
      ? await this.resolveColumn(pool, 'ads_acik', [
          'urunadi',
          'urun_adi',
          'product_name',
          'stokadi',
          'adi',
        ])
      : null;
    const openLineGroupCol = includeOpen
      ? await this.resolveColumn(pool, 'ads_acik', ['grup2', 'grup'])
      : null;
    const closedNameSql = closedLineNameCol
      ? `a.${closedLineNameCol}`
      : 'NULL::text';
    const closedGroupSql = closedLineGroupCol
      ? `a.${closedLineGroupCol}`
      : 'NULL::text';
    const openNameSql = openLineNameCol ? `a.${openLineNameCol}` : 'NULL::text';
    const openGroupSql = openLineGroupCol
      ? `a.${openLineGroupCol}`
      : 'NULL::text';
    const productNameExpr = `COALESCE(${[
      ...productNameCols,
      this.meaningfulNameSql('di.adi', 's.pluid'),
      this.meaningfulNameSql('s.line_name', 's.pluid'),
      `CAST(COALESCE(p.plu, di.sp_id, s.pluid) AS VARCHAR)`,
    ].join(', ')})`;
    const groupNameExpr = `COALESCE(NULLIF(BTRIM(pg.adi::text), ''), NULLIF(BTRIM(s.line_group::text), ''), '')`;
    const starMenuExpr = `(${this.starMenuPredicate('p.product_name')} OR ${this.starMenuPredicate('s.line_name')} OR ${this.starMenuPredicate(productNameExpr)})`;
    const menuExpr = `(${menuFlagExpr} OR ${starMenuExpr})`;
    const addonExpr = this.menuIncludedAddonPredicate(
      productNameExpr,
      groupNameExpr,
    );
    const pluSql = `COALESCE(p.plu, di.sp_id, s.pluid)`;

    const params: any[] = [kasa_nos, startDateOnly];
    let extraFilter = '';
    if (!includeOpen) {
      params.push(endDateOnly);
    }
    const sharedSet = new Set(
      (Array.isArray(sharedGroupIds) ? sharedGroupIds : [])
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n)),
    );
    const knownIds = (Array.isArray(knownGroupIds) ? knownGroupIds : [])
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n));
    const rivalIds = (Array.isArray(rivalGroupIds) ? rivalGroupIds : [])
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n));
    const fallbackKasas = (Array.isArray(fallbackKasaNos) ? fallbackKasaNos : [])
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0);
    const exclusiveIds = useArray
      ? (groupIds as number[]).filter((id) => !sharedSet.has(Number(id)))
      : [];
    const sharedInFilter = useArray
      ? (groupIds as number[]).filter((id) => sharedSet.has(Number(id)))
      : [];
    // Ortak + tanimsiz: ayni sipariste baskin subeye yaz (tek yerde)
    const useCompanionAttr = useArray && exclusiveIds.length > 0;
    if (useCompanionAttr) {
      params.push(exclusiveIds);
      const exclusiveParam = params.length;
      // Menü satirlari da companion: tip eslesmesi yeterli (tutar 0 olsa bile)
      // Paket/fişlerde kasa NULL olabiliyor — IS NOT DISTINCT FROM gerekli
      const ticketMatch = `c.adsno = l.adsno
              AND c.adtur IS NOT DISTINCT FROM l.adtur
              AND c.kasa IS NOT DISTINCT FROM l.kasa`;
      const lineWeight = `CASE
            WHEN COALESCE(c.adj_tutar, 0) <> 0 THEN ABS(c.adj_tutar)
            WHEN COALESCE(c.tutar, 0) <> 0 THEN ABS(c.tutar)
            ELSE 1
          END`;
      const anchorExists = `EXISTS (
            SELECT 1 FROM adjusted c
            WHERE ${ticketMatch}
              AND c.tip = ANY($${exclusiveParam})
          )`;
      const anchorAmt = `COALESCE((
            SELECT SUM(${lineWeight})
            FROM adjusted c
            WHERE ${ticketMatch}
              AND c.tip = ANY($${exclusiveParam})
          ), 0)`;
      const anchorMinTip = `COALESCE((
            SELECT MIN(c.tip)
            FROM adjusted c
            WHERE ${ticketMatch}
              AND c.tip = ANY($${exclusiveParam})
          ), 2147483647)`;
      let winsCompanion = anchorExists;
      const allBrandTips = Array.from(
        new Set([...exclusiveIds, ...rivalIds].map((n) => Number(n)).filter((n) => Number.isFinite(n))),
      );
      if (rivalIds.length) {
        params.push(rivalIds);
        const rivalParam = params.length;
        const rivalExists = `EXISTS (
            SELECT 1 FROM adjusted c
            WHERE ${ticketMatch}
              AND c.tip = ANY($${rivalParam})
          )`;
        const rivalAmt = `COALESCE((
            SELECT SUM(${lineWeight})
            FROM adjusted c
            WHERE ${ticketMatch}
              AND c.tip = ANY($${rivalParam})
          ), 0)`;
        const rivalMinTip = `COALESCE((
            SELECT MIN(c.tip)
            FROM adjusted c
            WHERE ${ticketMatch}
              AND c.tip = ANY($${rivalParam})
          ), 2147483647)`;
        // Bu subenin ozel urunu varsa; rakip varsa tutar / tip ile tek kazanan
        winsCompanion = `(
          ${anchorExists}
          AND (
            NOT (${rivalExists})
            OR ${anchorAmt} > ${rivalAmt}
            OR (
              ${anchorAmt} = ${rivalAmt}
              AND ${anchorMinTip} < ${rivalMinTip}
            )
          )
        )`;
      }
      // Sadece icecek (hicbir marka yemegi yok): kasa -> sube fallback
      if (fallbackKasas.length && allBrandTips.length) {
        params.push(allBrandTips);
        const brandParam = params.length;
        params.push(fallbackKasas);
        const fallbackParam = params.length;
        const noBrandFood = `NOT EXISTS (
            SELECT 1 FROM adjusted c
            WHERE ${ticketMatch}
              AND c.tip = ANY($${brandParam})
          )`;
        winsCompanion = `(
          (${winsCompanion})
          OR (
            ${noBrandFood}
            AND l.kasa = ANY($${fallbackParam})
          )
        )`;
      }
      let orParts = `l.tip = ANY($${exclusiveParam})`;
      if (sharedInFilter.length) {
        params.push(sharedInFilter);
        const sharedParam = params.length;
        orParts += `
        OR (
          l.tip = ANY($${sharedParam})
          AND ${winsCompanion}
        )`;
      }
      // Grup tanimsiz (tip null) veya hicbir subeye eslenmemis tip
      if (knownIds.length) {
        params.push(knownIds);
        const knownParam = params.length;
        orParts += `
        OR (
          (l.tip IS NULL OR NOT (l.tip = ANY($${knownParam})))
          AND ${winsCompanion}
        )`;
      } else {
        orParts += `
        OR (
          l.tip IS NULL
          AND ${winsCompanion}
        )`;
      }
      extraFilter += ` AND (
        ${orParts}
      )`;
    } else if (useArray) {
      params.push(groupIds);
      extraFilter += ` AND l.tip = ANY($${params.length})`;
    } else if (groupId) {
      params.push(groupId);
      extraFilter += ` AND l.tip = $${params.length}`;
    }
    if (usePlu) {
      params.push(plu);
      extraFilter += ` AND CAST(COALESCE(l.p_plu, l.pluid) AS TEXT) = CAST($${params.length} AS TEXT)`;
    }

    const dateClosed = includeOpen
      ? `AND a.raptar = $2::date`
      : `AND a.raptar >= $2::date AND a.raptar <= $3::date`;
    const dateOpen = `AND a.actar = $2::date`;

    const query = `
      WITH sales AS (
        SELECT
          'c-' || a.ctid::text as line_id,
          COALESCE(a.adsno, 0) as adsno,
          COALESCE(a.adtur, 0) as adtur,
          a.kasa as kasa,
          a.pluid,
          COALESCE(a.miktar, 0) as miktar,
          COALESCE(a.tutar, 0) as tutar,
          ${closedNameSql} as line_name,
          ${closedGroupSql} as line_group
        FROM ads_adisyon a
        WHERE a.kasa = ANY($1)
          ${dateClosed}
          AND a.pluid IS NOT NULL
        ${
          includeOpen
            ? `
        UNION ALL
        SELECT
          'o-' || a.ctid::text as line_id,
          COALESCE(a.adsno, 0) as adsno,
          COALESCE(a.adtur, 0) as adtur,
          a.kasa as kasa,
          a.pluid,
          COALESCE(a.miktar, 0) as miktar,
          COALESCE(a.tutar, 0) as tutar,
          ${openNameSql} as line_name,
          ${openGroupSql} as line_group
        FROM ads_acik a
        WHERE a.kasa = ANY($1)
          ${dateOpen}
          AND a.pluid IS NOT NULL
        `
            : ''
        }
      ),
      lined AS (
        SELECT
          s.line_id,
          s.adsno,
          s.adtur,
          s.kasa,
          s.pluid,
          s.miktar,
          s.tutar,
          s.line_name,
          ${pluSql} as p_plu,
          p.tip,
          ${productNameExpr} as product_name,
          ${groupNameExpr} as group_name,
          (${menuExpr}) as is_menu,
          (${addonExpr}) as is_addon,
          ${fold.catalogSelect}
        FROM sales s
        ${productJoin}
        LEFT JOIN product_group pg ON p.tip = pg.id
        ${fold.catalogJoin}
      ),
      ticket AS (
        SELECT
          adsno,
          adtur,
          COALESCE(SUM(CASE WHEN is_menu THEN tutar ELSE 0 END), 0) as menu_tutar,
          COALESCE(SUM(CASE WHEN NOT is_menu AND tutar <= 0 AND NOT is_addon THEN GREATEST(miktar, 0) ELSE 0 END), 0) as fold_qty,
          COUNT(*) FILTER (WHERE NOT is_menu AND tutar <= 0 AND NOT is_addon) as fold_lines,
          COALESCE(SUM(CASE WHEN NOT is_menu AND tutar <= 0 THEN GREATEST(miktar, 0) ELSE 0 END), 0) as zero_qty,
          COUNT(*) FILTER (WHERE NOT is_menu AND tutar <= 0) as zero_lines
        FROM lined
        GROUP BY adsno, adtur
      )${fold.pairCtes},
      adjusted AS (
        SELECT
          l.*,
          ${fold.adjCase} as adj_tutar
        ${fold.adjFrom}
      )
      ${
        byKasa
          ? `
      SELECT
          l.kasa as kasa,
          COALESCE(SUM(l.miktar), 0) as quantity,
          COALESCE(SUM(l.adj_tutar), 0) as total,
          COUNT(DISTINCT COALESCE(l.p_plu, l.pluid)) as products
      FROM adjusted l
      WHERE NOT COALESCE(l.is_menu, false)
        ${extraFilter}
      GROUP BY l.kasa
      ORDER BY total DESC
          `
          : `
      SELECT
          MAX(product_name) as product_name,
          COALESCE(p_plu, pluid) as plu,
          MAX(tip) as group_id,
          MAX(group_name) as group_name,
          COALESCE(SUM(miktar), 0) as quantity,
          COALESCE(SUM(adj_tutar), 0) as total
      FROM adjusted l
      WHERE NOT COALESCE(l.is_menu, false)
        ${extraFilter}
      GROUP BY COALESCE(p_plu, pluid)
      ORDER BY total DESC
          `
      }
    `;

    const rows = await this.db.executeQuery(pool, query, params);
    return rows;
  }

  async getProductSalesOrders(
    user: any,
    plu: number,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    if (!Number.isFinite(plu) || plu <= 0) {
      throw new Error('Geçerli ürün seçilmedi.');
    }

    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );

    let startDateOnly = format(start, 'yyyy-MM-dd');
    let endDateOnly = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      startDateOnly = biz;
      endDateOnly = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      startDateOnly = biz;
      endDateOnly = biz;
    }

    const productJoin = await this.productJoinOnTicketPlu(
      pool,
      'a.pluid',
      'p',
      'di',
    );
    const nameSql = this.ticketResolvedNameSql('a.pluid');
    const pluSql = this.ticketResolvedPluSql('a.pluid');
    const pluMatch = `(
        CAST(a.pluid AS TEXT) = CAST($4 AS TEXT)
        OR CAST(${pluSql} AS TEXT) = CAST($4 AS TEXT)
        OR CAST(di.id AS TEXT) = CAST($4 AS TEXT)
      )`;

    const closedQuery = `
      SELECT
        'closed' as status,
        a.adsno,
        COALESCE(a.adtur, 0) as adtur,
        MIN(a.kaptar)::date as tarih,
        MIN(a.kapsaat) as saat,
        MAX(a.masano) as masano,
        COALESCE(SUM(a.miktar), 0) as quantity,
        COALESCE(SUM(a.tutar), 0) as total,
        MAX(${nameSql}) as product_name
      FROM ads_adisyon a
      ${productJoin}
      WHERE a.raptar >= $1::date
        AND a.raptar <= $2::date
        AND a.kasa = ANY($3)
        AND ${pluMatch}
      GROUP BY a.adsno, COALESCE(a.adtur, 0)
    `;

    const params: any[] = [startDateOnly, endDateOnly, kasa_nos, plu];
    let query = closedQuery;

    if (period === 'today') {
      query = `
        WITH product_orders AS (
          ${closedQuery}
          UNION ALL
          SELECT
            'open' as status,
            a.adsno,
            COALESCE(a.adtur, 0) as adtur,
            MIN(a.actar)::date as tarih,
            MIN(a.acsaat) as saat,
            MAX(a.masano) as masano,
            COALESCE(SUM(a.miktar), 0) as quantity,
            COALESCE(SUM(a.tutar), 0) as total,
            MAX(${nameSql}) as product_name
          FROM ads_acik a
          ${productJoin}
          WHERE a.actar = $1::date
            AND a.kasa = ANY($3)
            AND ${pluMatch}
          GROUP BY a.adsno, COALESCE(a.adtur, 0)
        )
        SELECT * FROM product_orders
        ORDER BY tarih DESC, adsno DESC
      `;
    } else {
      query = `
        WITH product_orders AS (${closedQuery})
        SELECT * FROM product_orders
        ORDER BY tarih DESC, adsno DESC
      `;
    }

    const rows = await this.db.executeQuery(pool, query, params);
    return rows.map((r: any) => ({
      status: r.status,
      adsno: r.adsno,
      adtur: typeof r.adtur === 'number' ? r.adtur : Number(r.adtur || 0),
      tarih: r.tarih ? format(r.tarih, 'yyyy-MM-dd') : null,
      saat: r.saat || null,
      masano: r.masano,
      quantity: parseFloat(r.quantity || 0),
      total: parseFloat(r.total || 0),
      product_name: r.product_name,
    }));
  }

  async getDynamicMenuProductSales(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
    includeMenu = false,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );
    let startDateOnly = format(start, 'yyyy-MM-dd');
    let endDateOnly = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      startDateOnly = this.getBusinessDayDate(closingHour, 'today');
      endDateOnly = startDateOnly;
    } else if (period === 'yesterday') {
      startDateOnly = this.getBusinessDayDate(closingHour, 'yesterday');
      endDateOnly = startDateOnly;
    }

    const includeOpen = period === 'today';
    const menuFlagExpr = await this.dynamicMenuFlagSql(pool, 'p');

    const productNameCols: string[] = [];
    for (const col of [
      'product_name',
      'urun_adi',
      'urunadi',
      'stokadi',
      'adi',
      'name',
    ]) {
      if (await this.hasColumn(pool, 'product', col)) {
        productNameCols.push(this.meaningfulNameSql(`p.${col}`, 's.pluid'));
      }
    }
    const closedLineNameCol = await this.resolveColumn(pool, 'ads_adisyon', [
      'urunadi',
      'urun_adi',
      'product_name',
      'stokadi',
      'adi',
    ]);
    const closedLineGroupCol = await this.resolveColumn(pool, 'ads_adisyon', [
      'grup2',
      'grup',
    ]);
    const openLineNameCol = includeOpen
      ? await this.resolveColumn(pool, 'ads_acik', [
          'urunadi',
          'urun_adi',
          'product_name',
          'stokadi',
          'adi',
        ])
      : null;
    const openLineGroupCol = includeOpen
      ? await this.resolveColumn(pool, 'ads_acik', ['grup2', 'grup'])
      : null;

    const closedNameSql = closedLineNameCol
      ? `a.${closedLineNameCol}`
      : 'NULL::text';
    const closedGroupSql = closedLineGroupCol
      ? `a.${closedLineGroupCol}`
      : 'NULL::text';
    const openNameSql = openLineNameCol ? `a.${openLineNameCol}` : 'NULL::text';
    const openGroupSql = openLineGroupCol
      ? `a.${openLineGroupCol}`
      : 'NULL::text';

    const productNameExpr = `COALESCE(${[
      ...productNameCols,
      this.meaningfulNameSql('di.adi', 's.pluid'),
      this.meaningfulNameSql('s.line_name', 's.pluid'),
      `CAST(COALESCE(p.plu, di.sp_id, s.pluid) AS VARCHAR)`,
    ].join(', ')})`;
    const groupNameExpr = `COALESCE(NULLIF(BTRIM(pg.adi::text), ''), NULLIF(BTRIM(s.line_group::text), ''), '')`;
    const starMenuExpr = `(${this.starMenuPredicate('p.product_name')} OR ${this.starMenuPredicate('s.line_name')} OR ${this.starMenuPredicate(productNameExpr)})`;
    const menuExpr = `(${menuFlagExpr} OR ${starMenuExpr})`;
    const addonExpr = this.menuIncludedAddonPredicate(
      productNameExpr,
      groupNameExpr,
    );

    const fold = await this.menuRevenueFoldParts(pool);
    const productJoin = await this.productJoinOnTicketPlu(
      pool,
      's.pluid',
      'p',
      'di',
    );
    const query = `
      WITH sales AS (
        SELECT
          'c-' || a.ctid::text as line_id,
          COALESCE(a.adsno, 0) as adsno,
          COALESCE(a.adtur, 0) as adtur,
          a.pluid,
          COALESCE(a.miktar, 0) as miktar,
          COALESCE(a.tutar, 0) as tutar,
          COALESCE(a.bfiyat, 0) as bfiyat,
          ${closedNameSql} as line_name,
          ${closedGroupSql} as line_group
        FROM ads_adisyon a
        WHERE a.kasa = ANY($1)
          AND a.raptar >= $2::date
          AND a.raptar <= $3::date
          AND COALESCE(a.sturu, 0) NOT IN (1, 2, 4)
        ${
          includeOpen
            ? `
        UNION ALL
        SELECT
          'o-' || a.ctid::text as line_id,
          COALESCE(a.adsno, 0) as adsno,
          COALESCE(a.adtur, 0) as adtur,
          a.pluid,
          COALESCE(a.miktar, 0) as miktar,
          COALESCE(a.tutar, 0) as tutar,
          COALESCE(a.bfiyat, 0) as bfiyat,
          ${openNameSql} as line_name,
          ${openGroupSql} as line_group
        FROM ads_acik a
        WHERE a.kasa = ANY($1)
          AND a.actar = $2::date
          AND COALESCE(a.sturu, 0) NOT IN (1, 2, 4)
        `
            : ''
        }
      ),
      lined AS (
        SELECT
          s.line_id,
          s.adsno,
          s.adtur,
          s.pluid,
          s.miktar,
          s.tutar,
          s.bfiyat,
          s.line_name,
          s.line_group,
          COALESCE(p.plu, di.sp_id) as p_plu,
          p.tip,
          ${productNameExpr} as product_name,
          ${groupNameExpr} as group_name,
          (${menuExpr}) as is_menu,
          (${addonExpr}) as is_addon,
          ${fold.catalogSelect}
        FROM sales s
        ${productJoin}
        LEFT JOIN product_group pg ON p.tip = pg.id
        ${fold.catalogJoin}
      ),
      ticket AS (
        SELECT
          adsno,
          adtur,
          COALESCE(SUM(CASE WHEN is_menu THEN tutar ELSE 0 END), 0) as menu_tutar,
          COALESCE(SUM(CASE WHEN NOT is_menu AND tutar <= 0 AND NOT is_addon THEN GREATEST(miktar, 0) ELSE 0 END), 0) as fold_qty,
          COUNT(*) FILTER (WHERE NOT is_menu AND tutar <= 0 AND NOT is_addon) as fold_lines,
          COALESCE(SUM(CASE WHEN NOT is_menu AND tutar <= 0 THEN GREATEST(miktar, 0) ELSE 0 END), 0) as zero_qty,
          COUNT(*) FILTER (WHERE NOT is_menu AND tutar <= 0) as zero_lines
        FROM lined
        GROUP BY adsno, adtur
      )${fold.pairCtes},
      adjusted AS (
        SELECT
          l.*,
          ${fold.adjCase} as adj_tutar
        ${fold.adjFrom}
      ),
      agg AS (
        SELECT
          COALESCE(p_plu, pluid) as plu,
          product_name,
          group_name,
          tip as group_id,
          COALESCE(SUM(miktar), 0) as quantity,
          COALESCE(SUM(adj_tutar), 0) as total,
          CASE
            WHEN COALESCE(SUM(miktar), 0) > 0
              THEN COALESCE(SUM(adj_tutar), 0) / COALESCE(SUM(miktar), 0)
            ELSE COALESCE(MAX(bfiyat), 0)
          END as price,
          BOOL_OR(is_menu) as is_dynamic_menu,
          BOOL_AND(p_plu IS NULL) as missing_product
        FROM adjusted
        GROUP BY COALESCE(p_plu, pluid), product_name, group_name, tip
      )
      SELECT *
      FROM agg
      WHERE ($4::boolean OR NOT COALESCE(is_dynamic_menu, false))
      ORDER BY total DESC
    `;

    const rows = await this.db.executeQuery(pool, query, [
      kasa_nos,
      startDateOnly,
      endDateOnly,
      includeMenu,
    ]);
    return (rows || []).map((r: any) => ({
      plu: r.plu,
      product_name: r.product_name,
      group_name: r.group_name,
      group_id: r.group_id,
      quantity: Number(r.quantity) || 0,
      total: Number(r.total) || 0,
      price: Number(r.price) || 0,
      is_dynamic_menu: Boolean(r.is_dynamic_menu),
      missing_product: Boolean(r.missing_product),
    }));
  }

  async getProductGroups(user: any) {
    const { pool } = await this.getBranchPool(user);
    const branchId =
      Number(user?._branch_id) ||
      Number(user?.selected_branch_id) ||
      Number(user?.branches?.[user?.selected_branch || 0]?.id) ||
      0;
    const cacheKey = this.cache.generateKey(
      'product_groups',
      branchId || 'default',
    );

    const cached = await this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const q = `
      SELECT id, adi as name
      FROM product_group
      ORDER BY adi ASC
    `;
    const result = await this.db.executeQuery(pool, q, []);

    // Cache for 1 hour (product groups rarely change)
    await this.cache.set(cacheKey, result, 3600);
    return result;
  }

  async getPersonnel(user: any) {
    const branchIndex = user.selected_branch || 0;
    const branchId = user.branches[branchIndex]?.id;
    const cacheKey = this.cache.generateKey('personnel', branchId || 'default');

    const cached = await this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const { pool } = await this.getBranchPool(user);
    const q = `
      SELECT id, adi
      FROM personel
      ORDER BY adi ASC
    `;
    const result = await this.db.executeQuery(pool, q, []);

    // Cache for 30 minutes (personnel data rarely changes)
    await this.cache.set(cacheKey, result, 1800);
    return result;
  }

  async getUnpayable(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const w = this.getPeriodWindow(period, closingHour, startDate, endDate);
    const params: any[] = [kasa_nos];
    let dateFilter = '';
    if (period !== 'all') {
      dateFilter = this.unpayableDateFilter(period, w);
      params.push(w.startDateOnly, w.endDateOnly);
    }
    const productJoin = await this.productJoinOnTicketPlu(
      pool,
      'a.pluid',
      'p',
      'di',
    );
    const nameSql = this.ticketResolvedNameSql('a.pluid');
    const pluSql = this.ticketResolvedPluSql('a.pluid');
    const query = `
      SELECT 
        a.adtur,
        a.adsno,
        a.actar,
        a.acsaat,
        a.kaptar,
        a.masano,
        ${pluSql} as pluid,
        COALESCE(a.miktar, 0) as miktar,
        COALESCE(pf.fiyat, a.bfiyat, 0) as bfiyat,
        COALESCE(a.tutar, 0) as tutar,
        a.ack4,
        a.mustid,
        ${nameSql} as product_name,
        m.adi as musteri_adi,
        m.soyadi as musteri_soyadi
      FROM ads_adisyon a
      ${productJoin}
      LEFT JOIN product_fiyat pf ON CAST(pf.plu AS TEXT) = CAST(${pluSql} AS TEXT)
      LEFT JOIN ads_musteri m ON a.mustid = m.mustid
      WHERE a.kasa = ANY($1)
        AND ${this.unpayableAck4Filter('a')}
        ${dateFilter}
      ORDER BY a.kaptar DESC, a.adsno DESC
    `;
    const rows = await this.db.executeQuery(pool, query, params);
    return rows.map((r: any) => ({
      adtur: r.adtur,
      adsno: r.adsno,
      tarih: format(r.kaptar || r.actar, 'yyyy-MM-dd'),
      saat: r.acsaat || null,
      kapanis_tarih: r.kaptar ? format(r.kaptar, 'yyyy-MM-dd') : null,
      masano: r.masano,
      pluid: r.pluid,
      product_name: r.product_name,
      miktar: parseFloat(r.miktar),
      bfiyat: parseFloat(r.bfiyat),
      tutar:
        parseFloat(r.tutar) ||
        (parseFloat(r.miktar) || 0) * (parseFloat(r.bfiyat) || 0),
      ack4: r.ack4,
      mustid: r.mustid,
      musteri_adi: r.musteri_adi,
      musteri_soyadi: r.musteri_soyadi,
      musteri_fullname:
        `${r.musteri_adi || ''}${r.musteri_soyadi ? ' ' + r.musteri_soyadi : ''}`.trim(),
    }));
  }

  async getDebts(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );
    let dStart = format(start, 'yyyy-MM-dd');
    let dEnd = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      dStart = biz;
      dEnd = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      dStart = biz;
      dEnd = biz;
    }
    const query = `
      WITH agg AS (
        SELECT 
          ads_no,
          MAX(borcu) AS borc,
          MAX(islem_zamani) AS islem_zamani,
          MAX(fisno) AS fisno,
          MAX(pers_id) AS pers_id,
          MAX(musteri) AS musteri
        FROM ads_hareket
        WHERE kasano = ANY($1) AND DATE(islem_zamani) BETWEEN $2 AND $3
        GROUP BY ads_no
      )
      SELECT
        agg.ads_no,
        agg.borc,
        agg.fisno,
        agg.pers_id,
        agg.islem_zamani,
        agg.musteri,
        COALESCE(m.adi, '') as musteri_adi,
        COALESCE(m.soyadi, '') as musteri_soyadi,
        p.adi as personel_adi
      FROM agg
      LEFT JOIN ads_musteri m ON agg.musteri = m.mustid
      LEFT JOIN personel p ON agg.pers_id = p.id
      ORDER BY agg.islem_zamani DESC
    `;
    const rows = await this.db.executeQuery(pool, query, [
      kasa_nos,
      dStart,
      dEnd,
    ]);
    return rows.map((r: any) => ({
      adsno: r.ads_no,
      borc: parseFloat(r.borc || 0),
      fisno: r.fisno,
      pers_id: r.pers_id,
      personel_adi: r.personel_adi,
      mustid: r.musteri,
      musteri_fullname:
        `${r.musteri_adi}${r.musteri_soyadi ? ' ' + r.musteri_soyadi : ''}`.trim(),
      tarih: format(r.islem_zamani, 'yyyy-MM-dd'),
      saat: format(r.islem_zamani, 'HH:mm'),
    }));
  }

  async getDiscountOrders(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
    startTime?: string,
    endTime?: string,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );
    let dStart = format(start, 'yyyy-MM-dd');
    let dEnd = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      dStart = biz;
      dEnd = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      dStart = biz;
      dEnd = biz;
    }

    const params: any[] = [kasa_nos, dStart, dEnd];
    const isValidTime = (value?: string) =>
      typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    const timeFilters: string[] = [];
    const hasStartTime = isValidTime(startTime);
    const hasEndTime = isValidTime(endTime);
    if (hasStartTime && hasEndTime) {
      params.push(`${startTime}:00`);
      const startTimeIndex = params.length;
      params.push(`${endTime}:59`);
      const endTimeIndex = params.length;
      const isOvernightRange = startTime! > endTime!;
      timeFilters.push(
        isOvernightRange
          ? `(a_time.kapanis_saati::time >= $${startTimeIndex}::time OR a_time.kapanis_saati::time <= $${endTimeIndex}::time)`
          : `a_time.kapanis_saati::time BETWEEN $${startTimeIndex}::time AND $${endTimeIndex}::time`,
      );
    } else if (hasStartTime) {
      params.push(`${startTime}:00`);
      timeFilters.push(
        `a_time.kapanis_saati::time >= $${params.length}::time`,
      );
    } else if (hasEndTime) {
      params.push(`${endTime}:59`);
      timeFilters.push(
        `a_time.kapanis_saati::time <= $${params.length}::time`,
      );
    }

    const query = `
      WITH adisyon_agg AS (
        SELECT
          a.adsno,
          DATE(COALESCE(a.kaptar, a.raptar)) as rapor_tarihi,
          MAX(a.kapsaat) as kapanis_saati,
          MAX(a.acsaat) as acilis_saati,
          MAX(COALESCE(a.masano, 0)) as masa_no,
          MAX(a.garsonno) as garsonno
        FROM ads_adisyon a
        WHERE a.kasa = ANY($1)
          AND DATE(COALESCE(a.kaptar, a.raptar)) BETWEEN $2 AND $3
        GROUP BY a.adsno, DATE(COALESCE(a.kaptar, a.raptar))
      ),
      payments AS (
        SELECT 
          o.adsno,
          DATE(o.raptar) as raptar,
          COALESCE(SUM(o.otutar), 0) as net_tutar,
          COALESCE(SUM(o.iskonto), 0) as iskonto,
          COALESCE(SUM(o.otutar + o.iskonto), 0) as tutar,
          MAX(o.mustid) as mustid
        FROM ads_odeme o
        LEFT JOIN adisyon_agg a_time
          ON a_time.adsno = o.adsno
          AND a_time.rapor_tarihi = DATE(o.raptar)
        WHERE o.kasa = ANY($1)
          AND DATE(o.raptar) BETWEEN $2 AND $3
          AND o.iskonto > 0
          ${timeFilters.length ? `AND ${timeFilters.join(' AND ')}` : ''}
        GROUP BY o.adsno, DATE(o.raptar)
      )
      SELECT
        p.adsno,
        p.raptar as tarih,
        a.kapanis_saati,
        a.acilis_saati,
        a.masa_no,
        p.net_tutar,
        p.iskonto,
        p.tutar,
        COALESCE(CONCAT(COALESCE(m.adi, ''), ' ', COALESCE(m.soyadi, '')), '') as customer_name,
        p.mustid,
        per.adi as garson_adi
      FROM payments p
      LEFT JOIN adisyon_agg a
        ON a.adsno = p.adsno
        AND a.rapor_tarihi = p.raptar
      LEFT JOIN ads_musteri m ON p.mustid = m.mustid
      LEFT JOIN personel per ON a.garsonno = per.id
      ORDER BY p.raptar DESC, p.adsno DESC
    `;

    const rows = await this.db.executeQuery(pool, query, params);
    return rows;
  }

  // Yeni Personel Raporu - Detaylı
  async getPersonnelReport(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const { start, end } = this.getDateRange(
      period,
      closingHour,
      startDate,
      endDate,
    );

    let startDateOnly = format(start, 'yyyy-MM-dd');
    let endDateOnly = format(end, 'yyyy-MM-dd');
    if (period === 'today') {
      const biz = this.getBusinessDayDate(closingHour, 'today');
      startDateOnly = biz;
      endDateOnly = biz;
    } else if (period === 'yesterday') {
      const biz = this.getBusinessDayDate(closingHour, 'yesterday');
      startDateOnly = biz;
      endDateOnly = biz;
    }

    console.log(
      `[getPersonnelReport] period=${period}, startDateOnly=${startDateOnly}, endDateOnly=${endDateOnly}`,
    );

    // Personel bazlı satış ve sipariş özeti - raptar kullan
    const personnelQuery = `
      SELECT 
          a.garsonno as personnel_id,
          per.adi as personnel_name,
          COUNT(DISTINCT a.adsno) as order_count,
          COALESCE(SUM(a.tutar), 0) as total_sales,
          COALESCE(SUM(CASE WHEN a.sturu = 1 THEN a.tutar ELSE 0 END), 0) as ikram_total,
          COALESCE(SUM(CASE WHEN a.sturu = 2 THEN a.tutar ELSE 0 END), 0) as iade_total,
          COALESCE(SUM(CASE WHEN a.sturu = 4 THEN a.tutar ELSE 0 END), 0) as iptal_total,
          COUNT(CASE WHEN a.sturu = 1 THEN 1 END) as ikram_count,
          COUNT(CASE WHEN a.sturu = 2 THEN 1 END) as iade_count,
          COUNT(CASE WHEN a.sturu = 4 THEN 1 END) as iptal_count
      FROM ads_adisyon a
      LEFT JOIN personel per ON a.garsonno = per.id
      WHERE a.raptar >= $1::date AND a.raptar <= $2::date 
        AND a.kasa = ANY($3)
      GROUP BY a.garsonno, per.adi
      ORDER BY total_sales DESC
    `;

    const personnelRows = await this.db.executeQuery(pool, personnelQuery, [
      startDateOnly,
      endDateOnly,
      kasa_nos,
    ]);

    // Açık siparişleri de dahil et (bugün için) - actar kullan
    const openOrdersMap = new Map();
    if (period === 'today') {
      const openQuery = `
        SELECT 
            a.garsonno as personnel_id,
            COUNT(DISTINCT a.adsno) as open_order_count,
            COALESCE(SUM(a.tutar), 0) as open_total
        FROM ads_acik a
        WHERE a.actar >= $1::date AND a.actar <= $2::date 
          AND a.kasa = ANY($3)
        GROUP BY a.garsonno
      `;
      const openRows = await this.db.executeQuery(pool, openQuery, [
        startDateOnly,
        endDateOnly,
        kasa_nos,
      ]);
      openRows.forEach((row: any) => {
        openOrdersMap.set(row.personnel_id, {
          open_order_count: parseInt(row.open_order_count) || 0,
          open_total: parseFloat(row.open_total) || 0,
        });
      });
    }

    // Toplam hesapla
    let grandTotal = 0;
    let grandOrderCount = 0;

    const personnel = personnelRows.map((row: any) => {
      const openData = openOrdersMap.get(row.personnel_id) || {
        open_order_count: 0,
        open_total: 0,
      };
      const closedTotal = parseFloat(row.total_sales) || 0;
      const total = closedTotal + openData.open_total;
      const orderCount =
        (parseInt(row.order_count) || 0) + openData.open_order_count;

      grandTotal += total;
      grandOrderCount += orderCount;

      return {
        id: row.personnel_id,
        name: row.personnel_name || 'Bilinmiyor',
        order_count: orderCount,
        closed_order_count: parseInt(row.order_count) || 0,
        open_order_count: openData.open_order_count,
        total_sales: total,
        closed_sales: closedTotal,
        open_sales: openData.open_total,
        avg_ticket: orderCount > 0 ? total / orderCount : 0,
        ikram_total: parseFloat(row.ikram_total) || 0,
        iade_total: parseFloat(row.iade_total) || 0,
        iptal_total: parseFloat(row.iptal_total) || 0,
        ikram_count: parseInt(row.ikram_count) || 0,
        iade_count: parseInt(row.iade_count) || 0,
        iptal_count: parseInt(row.iptal_count) || 0,
      };
    });

    return {
      period: { start: startDateOnly, end: endDateOnly },
      summary: {
        total_sales: grandTotal,
        total_orders: grandOrderCount,
        personnel_count: personnel.length,
        avg_per_personnel:
          personnel.length > 0 ? grandTotal / personnel.length : 0,
      },
      personnel,
    };
  }

  async getCashReport(
    user: any,
    period: string,
    startDate?: string,
    endDate?: string,
  ) {
    const { pool, kasa_nos, closingHour } = await this.getBranchPool(user);
    const w = this.getPeriodWindow(period, closingHour, startDate, endDate);
    const startDateOnly = w.startDateOnly;
    const endDateOnly = w.endDateOnly;

    try {
      const paymentQuery = `
        SELECT
          to_char(o.raptar::date, 'YYYY-MM-DD') as tarih,
          o.kasa,
          COUNT(DISTINCT o.adsno)::int as tc,
          COALESCE(SUM(COALESCE(o.otutar, 0)), 0) as toplam
        FROM ads_odeme o
        WHERE o.kasa = ANY($3)
          AND o.raptar >= $1 AND o.raptar < $2
        GROUP BY o.raptar::date, o.kasa
        ORDER BY o.raptar::date DESC, o.kasa ASC
      `;
      const paymentRows = await this.db.executeQuery(pool, paymentQuery, [
        w.startTs,
        w.endTs,
        kasa_nos,
      ]);

      if (paymentRows && paymentRows.length > 0) {
        const missingByKey = new Map<string, number>();
        try {
          const missingRows = await this.db.executeQuery(
            pool,
            `
              SELECT
                to_char(a.raptar::date, 'YYYY-MM-DD') as tarih,
                a.kasa,
                COALESCE(SUM(COALESCE(a.tutar, 0)), 0) as tutar
              FROM ads_adisyon a
              WHERE a.kasa = ANY($3)
                AND a.raptar >= $1::date AND a.raptar < ($2::date + interval '1 day')
                AND NOT EXISTS (
                  SELECT 1 FROM ads_odeme o
                  WHERE o.kasa = a.kasa
                    AND o.adsno = a.adsno
                    AND COALESCE(o.adtur, 0) = COALESCE(a.adtur, 0)
                    AND o.raptar IS NOT DISTINCT FROM a.raptar
                )
              GROUP BY a.raptar::date, a.kasa
            `,
            [startDateOnly, endDateOnly, kasa_nos],
          );
          for (const row of missingRows || []) {
            const key = `${row.tarih}:${row.kasa}`;
            missingByKey.set(key, Number(row.tutar) || 0);
          }
        } catch {}

        const rows = paymentRows.map((r) => {
          const key = `${r.tarih}:${r.kasa}`;
          const extra = missingByKey.get(key) || 0;
          missingByKey.delete(key);
          const tutar = (Number(r.toplam) || 0) + extra;
          return {
            id: key,
            tarih: r.tarih,
            kasa: r.kasa,
            tc: r.tc,
            tutar: tutar.toFixed(2),
            aciklama: `Kasa: ${r.kasa} (İşlem: ${r.tc || 0})`,
          };
        });
        for (const [key, extra] of missingByKey) {
          if (!extra) continue;
          const sep = key.lastIndexOf(':');
          const tarih = key.slice(0, sep);
          const kasa = key.slice(sep + 1);
          rows.push({
            id: key,
            tarih,
            kasa,
            tc: 0,
            tutar: extra.toFixed(2),
            aciklama: `Kasa: ${kasa} (İşlem: 0)`,
          });
        }
        rows.sort((a, b) => {
          if (a.tarih === b.tarih) return Number(a.kasa) - Number(b.kasa);
          return a.tarih < b.tarih ? 1 : -1;
        });
        const total = rows.reduce((acc, r) => acc + (Number(r.tutar) || 0), 0);
        return {
          period: { start: startDateOnly, end: endDateOnly },
          count: rows.length,
          totals: { nakit: 0, kredi_karti: 0, yemek_karti: 0, diger: 0, toplam: total },
          rows,
          source: 'ads_odeme',
        };
      }
    } catch (error) {
      console.log('[getCashReport] ads_odeme fallback:', error?.message || error);
    }

    // Doğrudan sizin belirttiğiniz ve görselde teyit ettiğimiz yapı:
    // tarih, kasa, ykt, toplam, z_tutar, tc
    const kasaListQuery = `
      SELECT DISTINCT kasa
      FROM kasa_raporu
      WHERE tarih::date >= $1::date AND tarih::date <= $2::date
      ORDER BY kasa ASC
    `;

    let kasaListRows: any[] = [];
    try {
      kasaListRows = await this.db.executeQuery(pool, kasaListQuery, [
        startDateOnly,
        endDateOnly,
      ]);
    } catch {}

    const detectedKasas = kasaListRows
      .map((r) => (r?.kasa === null || typeof r?.kasa === 'undefined' ? null : Number(r.kasa)))
      .filter((n) => Number.isFinite(n)) as number[];

    const kasaFilter =
      detectedKasas.length > 0 ? detectedKasas : Array.isArray(kasa_nos) ? kasa_nos : [];

    const query =
      kasaFilter.length > 0
        ? `
      SELECT 
        id,
        tarih,
        kasa,
        tc,
        ykt,
        toplam,
        z_tutar
      FROM kasa_raporu
      WHERE tarih::date >= $1::date AND tarih::date <= $2::date
        AND kasa = ANY($3)
      ORDER BY tarih DESC, id DESC
    `
        : `
      SELECT 
        id,
        tarih,
        kasa,
        tc,
        ykt,
        toplam,
        z_tutar
      FROM kasa_raporu
      WHERE tarih::date >= $1::date AND tarih::date <= $2::date
      ORDER BY tarih DESC, id DESC
    `;
    const params =
      kasaFilter.length > 0
        ? [startDateOnly, endDateOnly, kasaFilter]
        : [startDateOnly, endDateOnly];

    console.log('[getCashReport] SQL:', query, params);
    let rows = await this.db.executeQuery(pool, query, params);

    // Eğer veri yoksa, tarih ve kasa filtresi olmadan son 50 kaydı getir (fallback)
    if (!rows || rows.length === 0) {
      console.log(
        '[getCashReport] No data with filters, getting absolute latest 50 rows.',
      );
      const fallbackQuery = `
        SELECT id, tarih, kasa, tc, ykt, toplam, z_tutar 
        FROM kasa_raporu 
        ORDER BY tarih DESC, id DESC 
        LIMIT 50
      `;
      rows = await this.db.executeQuery(pool, fallbackQuery, []);
    }

    // Yardımcı: metin/noktalı sayıları sayıya çevir
    const parseAmount = (val: any): number => {
      if (val === null || typeof val === 'undefined') return 0;
      if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
      if (typeof val === 'string') {
        const s = val.trim();
        if (!s) return 0;
        // 12.345,67 → 12345.67
        const normalized = s.replace(/\./g, '').replace(',', '.');
        const n = parseFloat(normalized);
        return Number.isFinite(n) ? n : 0;
      }
      const n = Number(val);
      return Number.isFinite(n) ? n : 0;
    };

    // Toplamları hesapla (öncelik: toplam > z_tutar > ykt)
    const totals = rows.reduce(
      (acc, row) => {
        const candidates = [
          parseAmount(row.toplam),
          parseAmount(row.z_tutar),
          parseAmount(row.ykt),
        ];
        const val =
          candidates.find((n) => n > 0) ?? candidates.find((n) => n !== 0) ?? 0;
        acc.toplam += val;
        return acc;
      },
      { nakit: 0, kredi_karti: 0, yemek_karti: 0, diger: 0, toplam: 0 },
    );

    console.log('[getCashReport] Totals calculated:', totals);

    return {
      period: { start: startDateOnly, end: endDateOnly },
      count: rows.length,
      totals,
      rows: rows.map((row) => {
        const candidates = [
          parseAmount(row.toplam),
          parseAmount(row.z_tutar),
          parseAmount(row.ykt),
        ];
        const val =
          candidates.find((n) => n > 0) ?? candidates.find((n) => n !== 0) ?? 0;
        return {
          id: row.id,
          tarih: row.tarih
            ? format(new Date(row.tarih), 'yyyy-MM-dd')
            : startDateOnly,
          kasa: row.kasa,
          tc: row.tc,
          tutar: val.toFixed(2),
          aciklama: `Kasa: ${row.kasa} (İşlem: ${row.tc || 0})`,
        };
      }),
      source: 'kasa_raporu',
    };
  }
}
