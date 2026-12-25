// One-time copy from the old version (Firebase): signs in to the old account, reads its auctions (saved copies
// included) and their logos, then signs out again. The control panel writes them into the new database.
// Firebase is only loaded when someone uses "Bring over my auctions".
import { firebaseConfig } from './shared.js?v=202612251555';

const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';

export async function readOld(email, password) {
  const [{ initializeApp }, { getAuth, signInWithEmailAndPassword, signOut }, { getFirestore, collection, getDocs, doc, getDoc }] =
    await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = initializeApp(firebaseConfig, 'old-version-' + Date.now());
  const auth = getAuth(app);
  const cred = await signInWithEmailAndPassword(auth, email, password);
  try {
    const db = getFirestore(app);
    const oldUser = (cred && cred.user) || auth.currentUser;
    const qs = await getDocs(collection(db, 'users', oldUser.uid, 'auctions'));
    const auctions = qs.docs.map(d => ({id:d.id, data:JSON.parse(JSON.stringify(d.data()))}));
    const logos = {};
    for (const a of auctions) {
      const id = a.data.logoId;
      if (!id || id in logos) continue;
      try { const s = await getDoc(doc(db, 'live', id)); logos[id] = s.exists() ? s.data().logo || null : null; }
      catch (e) { logos[id] = null; }
    }
    return {auctions, logos};
  } finally {
    try { await signOut(auth); } catch (e) {}
  }
}
