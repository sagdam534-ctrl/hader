/* Firebase adapter for the Hader static app. Uses Firebase compat SDKs loaded by index.html. */
(function () {
  const apps = {};
  const empty = (data = null) => ({ data, error: null });
  const fail = (error) => ({ data: null, error });
  const asError = (error) => ({ message: error?.message || String(error), code: error?.code || 'firebase/error' });
  const plain = (value) => {
    if (value && typeof value.toDate === 'function') return value.toDate().toISOString();
    if (Array.isArray(value)) return value.map(plain);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
    return value;
  };

  function authAdapter(auth, db, secondary) {
    return {
      get currentUser() { return auth.currentUser; },
      async signInWithPassword({ email, password }) {
        try { const c = await auth.signInWithEmailAndPassword(email, password); return { data: { user: c.user, session: { user: c.user } }, error: null }; }
        catch (e) { return fail(asError(e)); }
      },
      async signUp({ email, password, options = {} }) {
        try {
          const c = await auth.createUserWithEmailAndPassword(email, password);
          const uid = c.user.uid;
          const ownerSnap = await db.collection('users').where('role', '==', 'owner').limit(1).get();
          const role = ownerSnap.empty ? 'owner' : 'teacher';
          const name = options.data?.name || '—';
          const phone = email.split('@')[0];
          const batch = db.batch();
          batch.set(db.collection('users').doc(uid), { id: uid, name, phone, role, created_at: new Date().toISOString() });
          if (role === 'teacher') batch.set(db.collection('teachers').doc(), { user_id: uid, name, phone, is_active: false, sub_start: null, sub_end: null, trial_start: null, trial_end: null, created_at: new Date().toISOString() });
          await batch.commit();
          return { data: { user: c.user, identities: [{ id: uid }] }, error: null };
        } catch (e) { return fail(asError(e)); }
      },
      async signOut() { try { await auth.signOut(); return { error: null }; } catch (e) { return { error: asError(e) }; } },
      async updateUser({ password }) { try { await auth.currentUser.updatePassword(password); return empty(); } catch (e) { return fail(asError(e)); } },
      async getSession() { return { data: { session: auth.currentUser ? { user: auth.currentUser } : null }, error: null }; },
      onAuthStateChange(callback) { return { data: { subscription: { unsubscribe: () => {} } } }; },
      _auth: auth,
      _secondary: secondary
    };
  }

  class Query {
    constructor(db, table, auth) { this.db = db; this.table = table; this.auth = auth; this.filters = []; this.start = 0; this.end = 999999; this.op = 'select'; this.payload = null; this.conflict = null; this._select = false; }
    select() { this._select = true; return this; }
    eq(field, value) { this.filters.push([field, '==', value]); return this; }
    not(field, operator, value) { if (operator === 'is' && value === null) this.filters.push([field, '!=', null]); return this; }
    range(start, end) { this.start = start; this.end = end; return this; }
    insert(payload) { this.op = 'insert'; this.payload = payload; return this; }
    update(payload) { this.op = 'update'; this.payload = payload; return this; }
    delete() { this.op = 'delete'; return this; }
    upsert(payload, options = {}) { this.op = 'upsert'; this.payload = payload; this.conflict = options.onConflict; return this; }
    async maybeSingle() { const r = await this.execute(); return { data: r.data?.[0] || null, error: r.error }; }
    async single() { const r = await this.execute(); return { data: r.data?.[0] || null, error: r.error }; }
    then(resolve, reject) { return this.execute().then(resolve, reject); }
    async execute() {
      try {
        const col = this.db.collection(this.table);
        if (this.op === 'select') {
          if (this.table === 'users' && this.filters.length === 1 && this.filters[0][0] === 'id' && this.auth.currentUser && this.filters[0][2] === this.auth.currentUser.uid) {
            const d = await col.doc(this.auth.currentUser.uid).get();
            return empty(d.exists ? [{ id: d.id, ...plain(d.data()) }] : []);
          }
          let q = col;
          const scoped = ['groups', 'students', 'attendance', 'expenses'];
          if (scoped.includes(this.table) && this.auth.currentUser && !this.filters.some(x => x[0] === 'teacher_id')) {
            const ts = await this.db.collection('teachers').where('user_id', '==', this.auth.currentUser.uid).limit(1).get();
            if (!ts.empty) this.filters.push(['teacher_id', '==', ts.docs[0].id]);
          }
          for (const [f, op, v] of this.filters) q = q.where(f, op, v);
          const snap = await q.get();
          const rows = snap.docs.map(d => ({ id: d.id, ...plain(d.data()) })).slice(this.start, this.end + 1);
          return empty(rows);
        }
        if (this.op === 'insert') {
          const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
          const batch = this.db.batch(), out = [];
          for (const row of rows) { const ref = col.doc(); const item = { ...row, id: ref.id }; batch.set(ref, item); out.push(item); }
          await batch.commit(); return empty(out);
        }
        if (this.op === 'upsert') {
          const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
          const out = [];
          for (const row of rows) {
            let ref = row.id ? col.doc(row.id) : null;
            if (!ref && this.conflict) { let q = col; for (const key of this.conflict.split(',')) q = q.where(key.trim(), '==', row[key.trim()]); const s = await q.limit(1).get(); ref = s.empty ? col.doc() : s.docs[0].ref; }
            ref = ref || col.doc(); const item = { ...row, id: ref.id }; await ref.set(item, { merge: true }); out.push(item);
          }
          return empty(out);
        }
        let q = col; for (const [f, op, v] of this.filters) q = q.where(f, op, v);
        const snap = await q.get(); const docs = snap.docs;
        if (this.op === 'delete') { const b = this.db.batch(); docs.forEach(d => b.delete(d.ref)); await b.commit(); return empty(docs.map(d => ({ id: d.id, ...plain(d.data()) }))); }
        const b = this.db.batch(); docs.forEach(d => b.set(d.ref, this.payload, { merge: true })); await b.commit();
        return empty(docs.map(d => ({ id: d.id, ...plain(d.data()), ...this.payload })));
      } catch (e) { return fail(asError(e)); }
    }
  }

  function client(config, options = {}) {
    const name = options.auth?.storageKey || (options.auth?.persistSession === false ? 'hader-secondary' : 'hader-main');
    let app;
    try { app = firebase.app(name); } catch (_) { app = firebase.initializeApp(config, name); }
    const auth = app.auth();
    if (options.auth?.persistSession === false) auth.setPersistence(firebase.auth.Auth.Persistence.NONE).catch(() => {});
    const db = app.firestore();
    const api = { auth: authAdapter(auth, db, name !== 'hader-main'), from: (table) => new Query(db, table, auth), removeChannel: async () => {}, channel: () => ({ on: function () { return this; }, subscribe: function () { return this; } }) };
    api.rpc = async (fn, args = {}) => {
      try {
        const uid = auth.currentUser?.uid; if (!uid) throw new Error('يجب تسجيل الدخول أولاً');
        if (fn === 'start_trial') {
          const s = await db.collection('teachers').where('user_id', '==', uid).limit(1).get(); if (!s.empty) { const d = s.docs[0]; const t = d.data(); if (t.is_active && !t.trial_start) { const now = new Date(); const end = new Date(now); end.setDate(end.getDate() + 6); await d.ref.update({ trial_start: now.toISOString().slice(0, 10), trial_end: end.toISOString().slice(0, 10) }); } }
        } else if (fn === 'update_my_name') {
          const name = args.n; await db.collection('users').doc(uid).set({ name }, { merge: true }); const s = await db.collection('teachers').where('user_id', '==', uid).get(); const b = db.batch(); s.docs.forEach(d => b.set(d.ref, { name }, { merge: true })); await b.commit();
        } else if (fn === 'delete_teacher') {
          const td = await db.collection('teachers').doc(args.tid).get(); if (td.exists) { const teacher = td.data(); await td.ref.delete(); if (teacher.user_id) await db.collection('users').doc(teacher.user_id).delete(); }
        }
        return empty(null);
      } catch (e) { return fail(asError(e)); }
    };
    return api;
  }
  window.firebaseClient = client;
})();
