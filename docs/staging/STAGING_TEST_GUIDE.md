# Operavia — Guide test staging (Darija)

Objectif: nتحققو men migrations `0001 → 0009`, RLS, invitations, storage,
offline w AI approval queue 3la Supabase **تجريبي**, قبل أي déploiement
حقيقي wla données شخصية. Had guide ma kayستعملش production.

## 0. قواعد السلامة — قبل ma tbda

- Projet Supabase **jديد w منفصل** smito metalan `operavia-staging`.
  أبدا ma tطبقش had migrations 3la projet fih données حقيقية.
- Ma tحطش `SUPABASE_SERVICE_ROLE_KEY` f repo, f chat, wla f navigateur.
  Hiya server-only. L'app kayستعمل ghir `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  + RLS.
- Données test ghir: emails وهمية wla dyalek l test, wla documents
  تجريبية. Ma tرفعش documents عائلية/مالية حقيقية l staging.
- Ila شي migration فشلات: **وقف**, صوّر erreur w رقم migration, w ma
  tكملش اللي بعدها. صيفط erreur l Muse bach yصلح migration jdida —
  ma nبدلوش migration تطبقات صافي.

## 1. صاوب projet Supabase staging

1. Dkhol l https://supabase.com/dashboard w dir **New project**.
2. Name: `operavia-staging`. Region: أقرب وحدة lik (Europe West metalan).
3. Database password: صاوب وحدة قوية w خزنها f password manager dyalek.
   Ma tصيفطهاش f chat.
4. Tsennna projet yكمل provisioning.

## 2. طبّق migrations b tartib

F Dashboard: **SQL Editor → New query**. L kol fichier, copier contenu
kamal men repo (`supabase/migrations/…` f branche `codex/core-foundation`),
coller, w **Run**. Tartib إجباري:

1. `0001_core_foundation.sql`
2. `0002_role_permissions.sql`
3. `0003_authorization_hardening.sql`
4. `0004_phase3_phase4_hardening.sql`
5. `0005_audit_and_member_profiles.sql`
6. `0006_workspace_invitations.sql`
7. `0007_document_storage.sql`
8. `0008_ai_gateway.sql`
9. `0009_culinary.sql`

Kol wahed khasso yرجع success bla erreur. Ila erreur: وقف w سجل
`migration + message erreur + ligne` ila bayna.

Men be3d, شغل `docs/staging/staging-checks.sql` f SQL Editor: kayتحقق
men tables, RLS مفعلة, bucket privé `operavia-documents`, w fonctions
`accept_workspace_invitation` w `execute_ai_proposal` موجودين. Kol
résultat khasso ykoun `ok = true`.

## 3. صاوب comptes test

Operavia invite-only: ma kinch inscription publique, donc comptes
kayتصاوبو men عند owner f Supabase.

1. **Authentication → Users → Add user**: صاوب compte owner b email
   dyalek l test w password قوية. أكد email ila طلب.
2. صاوب compte tani `member-test` b email آخر عندك accès lih (bach
   تجرب invitation). Password dyalo ghir l test.
3. **Authentication → URL Configuration**: Site URL = URL dyal app
   staging/local (metalan `http://localhost:3000`), w Redirect URLs zid
   `http://localhost:3000/reset-password` w nafs chi l domaine staging
   ila deployé.

## 4. ربط app b staging

F environnement local wla preview deployment, حط env vars (شوف
`.env.example`):

```text
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_SUPABASE_URL=https://<staging-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key men Settings → API>
NEXT_PUBLIC_APP_ENV=staging
AI_PROVIDER_ENABLED=false
```

`SUPABASE_SERVICE_ROLE_KEY` ma تحتاجوش l app daba — خليه خاوي.
AI provider خليه طافي f staging حتى ينجح test الأساسي.

شغل app (`npm run dev`) wla deploy preview, w dkhol b compte owner.

## 5. Checklist test — علم kol wahed

### Auth w workspace
- [ ] Login b owner kayخدم, w `/dashboard` kayبين Command Center.
- [ ] Sign out kayرجعك l login, w `/dashboard` bla login kayحولك l login.
- [ ] Forgot password: email kayوصل, lien kayفتح `/reset-password`,
      w password jdida (12+ caractères, majuscule, minuscule, رقم) katخدم.
- [ ] Créer workspace "Staging Test" type PERSONAL: katبان f dashboard,
      w nta OWNER.
- [ ] Créer workspace tani b **nafs slug**: erreur واضحة slug مأخوذ.

### Tasks / Projects / Notes
- [ ] Créer task b priorité w due date, بدّل statut l DONE, w رجعها.
- [ ] Assigner task l membre (men be3d invitation) kayخدم.
- [ ] Créer projet, w projet b target date قبل start date kayترفض.
- [ ] Créer note "Café crème brûlée", w recherche "cafe brulee" katلقاها.
- [ ] Delete task/note/projet: kayختفيو men liste (soft delete).

### Invitations w rôles — أهم test sécurité
- [ ] Men Members, inviter email dyal compte member-test b rôle MEMBER:
      lien kayبان **مرة وحدة**.
- [ ] F navigateur privé, dkhol b member-test w فتح lien: accept kayخدم
      w workspace kayبان lih.
- [ ] عاود فتح **nafs lien**: khasso yفشل (token تستعمل).
- [ ] Inviter email آخر w جرّب تقبل b compte مختلف: khasso yفشل b
      message عام.
- [ ] Member ma y9derch yبدل rôle dyalo, ma y9derch yحذف owner, w ma
      y9derch yعطي ADMIN wla OWNER.
- [ ] Member kayشوف ghir workspaces اللي عضو فيهم; workspace آخر b URL
      مباشرة kayرجع 404.

### Documents w storage
- [ ] Upload PDF sghir: kayبان b version v1 w checksum.
- [ ] Download kayخدم b lien signé, w lien kayسالي men be3d ~60 ثانية.
- [ ] Upload version jdida: v2 katبان, w download kayجيب jdida.
- [ ] Upload fichier `.html` wla `.svg`: kayترفض.
- [ ] Member-test VIEWER (بدل rôle dyalo) ma y9derch yرفع document.
- [ ] F Supabase **Storage**: bucket `operavia-documents` **Private**,
      w fichiers تحت `{workspace_id}/{document_id}/…`.

### Offline w sync
- [ ] F page Tasks, قطع connexion (DevTools → Network → Offline wla
      mode avion): créer task, بدّل statut, supprimer task أخرى.
      Badge "Queued offline" kayبان.
- [ ] رجّع connexion: sync kayبدا بوحدو w tasks kayوصلو l server
      (تحقق b refresh wla men compte آخر).
- [ ] Conflit: بدّل task f joj navigateurs, wahed offline; mli yرجع
      online, panneau conflit kayبان w **Keep my change / Discard mine**
      kayخدمو.
- [ ] Sign out men be3d queue offline: données محلية katتمسح.

### AI assistant w approval queue
- [ ] Assistant: recherche "cafe" katلقى note; `task: Test AI` katصاوب
      proposition PENDING, **ma katصاوبش task مباشرة**.
- [ ] Approve & execute: task katتصاوب w proposition katولي EXECUTED.
- [ ] `done: Test AI` + approve: task katولي DONE.
- [ ] Reject proposition: والو ma kayتنفذ.
- [ ] Bouton "Ask AI provider" w provider طافي: message واضح بلي ma
      مربوطش w حتى donnée ma خرجات.
- [ ] Member MEMBER (ماشي owner/ADMIN) ma y9derch yوافق 3la proposition.

### Culinary
- [ ] Créer recette b ingrédients b coûts: total w coût/serving صحيحين
      (حسبهم b يدك: quantité × coût unitaire).
- [ ] Scale men 4 l 10 servings: quantités w coût kayتضربو f 2.5.
- [ ] Recherche b ingrédient katلقى recette. Delete: katختفي.

### Audit
- [ ] F Supabase **Table Editor → audit_logs**: تغييرات tasks/notes/
      documents/recipes مسجلة b user w workspace, bla contenu كامل.

## 6. Ila نجح kolchi

1. سجل résultat: date, commit head اللي تجرب, w ay ملاحظات.
2. عاد نقررو: repo ywelli **private**, réconciliation `foundation → main`,
   hosting/budget, w merge — kollha قرارات owner صريحة.
3. Staging kayبقى l tests; production projet **آخر منفصل** b migrations
   نفسهم w données حقيقية ghir men be3d merge w déploiement متحقق منو.

## 7. Ila فشل شي test

صيفط l Muse: numéro test, achno درتي, achno توقعتي, achno وقع, w
message erreur ila kin — **bla passwords wla keys**. Ghadi nصلح f
migration/code jdid w nعاودو test 3la staging نظيف ila لزم.
