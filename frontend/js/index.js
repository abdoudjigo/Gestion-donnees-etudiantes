/**
 * index.js — Logique complète de la page principale
 *
 * Sections :
 *  1. Variables globales et démarrage
 *  2. Chargement des classes et matières
 *  3. Calcul moyenne JSON (depuis notes_raw)
 *  4. Affichage de la liste des étudiants
 *  5. Édition cellule double-clic
 *  6. Pagination numérotée
 *  7. Import JSON depuis la liste
 *  8. Archivage
 *  9. Formulaire d'ajout
 * 10. Modale d'édition (belle interface)
 * 11. Utilitaires (esc, toast)
 */

// ════════════════════════════════════════════════════════════
// 1. VARIABLES GLOBALES ET DÉMARRAGE
// ════════════════════════════════════════════════════════════

let page            = 1;   // page courante
let limit           = 10;  // lignes par page
let total           = 0;   // total étudiants (pour pagination)
let listeMatieres   = [];  // matières chargées depuis la DB
let compteurMatieres = 0;  // ID unique pour chaque bloc matière

document.addEventListener('DOMContentLoaded', async () => {

    // Charger les données de référence avant l'affichage
    await chargerClasses();    // remplit les selects classe
    await chargerMatieres();   // remplit listeMatieres

    // Afficher la première page
    await chargerEtudiants();

    // ── Événements des filtres ───────────────────────────────
    document.getElementById('searchInput')
        .addEventListener('input', () => { page = 1; chargerEtudiants(); });
    document.getElementById('sourceFilter')
        .addEventListener('change', () => { page = 1; chargerEtudiants(); });
    document.getElementById('classeFilter')
        .addEventListener('change', () => { page = 1; chargerEtudiants(); });
    document.getElementById('limitSelect')
        .addEventListener('change', () => {
            limit = parseInt(document.getElementById('limitSelect').value);
            page  = 1;
            chargerEtudiants();
        });

    // Fermer la modale en cliquant sur l'overlay
    document.getElementById('modaleEdit')
        .addEventListener('click', function(e) {
            if (e.target === this) fermerModale();
        });
});

// ════════════════════════════════════════════════════════════
// 2. CLASSES ET MATIÈRES
// ════════════════════════════════════════════════════════════

/** Charge les classes et remplit les selects filtres + formulaire. */
async function chargerClasses() {
    const res = await getClasses();
    if (!res.success) return;
    const selFiltre = document.getElementById('classeFilter');
    const selForm   = document.getElementById('fClasse');
    res.data.forEach(c => {
        selFiltre.innerHTML += `<option value="${c.nom}">${c.nom}</option>`;
        selForm.innerHTML   += `<option value="${c.nom}">${c.nom}</option>`;
    });
}

/**
 * Charge les matières depuis la DB.
 * Stocké dans listeMatieres (variable globale) pour les selects
 * du formulaire d'ajout — évite de rappeler l'API à chaque clic.
 */
async function chargerMatieres() {
    const res = await getMatieres();
    if (res.success && res.data) {
        listeMatieres = res.data; // [{ id:1, nom:"Math" }, ...]
    }
}

// ════════════════════════════════════════════════════════════
// 3. CALCUL MOYENNE JSON (côté frontend)
// ════════════════════════════════════════════════════════════

/**
 * Calcule la moyenne générale d'un étudiant JSON depuis notes_raw.
 *
 * notes_raw est une string Python comme :
 *   "{'Math': {'devoirs': [14.0, 15.0], 'examen': 10.0, 'moyenne': 11.5}, ...}"
 *
 * On extrait toutes les valeurs 'moyenne': X.XX avec une regex,
 * puis on calcule leur moyenne (= moyenne générale).
 * On filtre les valeurs > 20 pour ignorer les données aberrantes.
 *
 * @param {string} notesRaw
 * @returns {number|null}
 */
function calculerMoyenneJson(notesRaw) {
    if (!notesRaw || typeof notesRaw !== 'string') return null;
    try {
        const regex   = /'moyenne':\s*([\d.]+)/g;
        const valeurs = [];
        let match;
        while ((match = regex.exec(notesRaw)) !== null) {
            const v = parseFloat(match[1]);
            if (!isNaN(v) && v >= 0 && v <= 20) valeurs.push(v);
        }
        if (valeurs.length === 0) return null;
        return Math.round(
            (valeurs.reduce((a, b) => a + b, 0) / valeurs.length) * 100
        ) / 100;
    } catch (e) {
        return null;
    }
}

// ════════════════════════════════════════════════════════════
// 4. LISTE DES ÉTUDIANTS
// ════════════════════════════════════════════════════════════

/**
 * Charge et affiche la page courante des étudiants.
 *  - DB  : moyennes chargées en parallèle via Promise.all
 *  - JSON : moyennes calculées depuis notes_raw en JS (sans appel API)
 */
async function chargerEtudiants() {
    const search = document.getElementById('searchInput').value.trim();
    const source = document.getElementById('sourceFilter').value;
    const classe = document.getElementById('classeFilter').value;
    const tbody  = document.getElementById('tableBody');

    // Spinner
    tbody.innerHTML = `
        <tr>
            <td colspan="9" class="text-center py-16 text-gray-400">
                <i class="fas fa-spinner fa-spin text-3xl mb-3 block text-blue-300"></i>
                <p class="text-sm">Chargement en cours...</p>
            </td>
        </tr>`;

    const res = await getEtudiants(page, limit, search, source, classe);

    if (!res.success) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" class="text-center py-16 text-red-400">
                    <i class="fas fa-exclamation-triangle text-3xl mb-3 block"></i>
                    <p>Erreur de connexion — vérifiez que le backend tourne (port 8000)</p>
                </td>
            </tr>`;
        return;
    }

    total = res.total || 0;
    const etudiants = res.data || [];

    majPagination();
    majBoutonImport();

    if (etudiants.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" class="text-center py-16 text-gray-400">
                    <i class="fas fa-search text-3xl mb-3 block"></i>
                    <p>Aucun étudiant pour ces critères</p>
                </td>
            </tr>`;
        return;
    }

    // ── Charger les moyennes DB en parallèle ─────────────────
    // Promise.all envoie tous les appels simultanément (plus rapide que séquentiel)
    const etudiantsDb  = etudiants.filter(e => e.source === 'DB' && e.id);
    const moyennesDb   = {};

    if (etudiantsDb.length > 0) {
        const resultats = await Promise.all(etudiantsDb.map(e => getNotes(e.id)));
        etudiantsDb.forEach((e, i) => {
            const r = resultats[i];
            moyennesDb[e.id] = (r.success && r.data) ? r.data.moyenne_generale : null;
        });
    }

    // ── Construire le HTML des lignes ────────────────────────
    tbody.innerHTML = etudiants.map((e, index) => {

        // Badge source
        const badge = e.source === 'DB'
            ? `<span class="badge-db px-2.5 py-1 rounded-full text-xs font-bold">
                   <i class="fas fa-database mr-1 text-green-500"></i>DB
               </span>`
            : `<span class="badge-json px-2.5 py-1 rounded-full text-xs font-bold">
                   <i class="fas fa-file-code mr-1 text-blue-500"></i>JSON
               </span>`;

        // ── Cellule moyenne ───────────────────────────────────
        let cellMoy;
        if (e.source === 'DB' && e.id) {
            const moy = moyennesDb[e.id];
            if (moy !== null && moy !== undefined) {
                const cls = moy >= 10 ? 'moy-ok' : 'moy-nok';
                const bg  = moy >= 10
                    ? 'bg-green-50 border-green-200 text-green-700'
                    : 'bg-red-50 border-red-200 text-red-600';
                cellMoy = `
                    <button onclick="ouvrirModaleEdit(${e.id})"
                            class="font-bold text-sm px-3 py-1 rounded-lg border
                                   ${bg} hover:opacity-80 transition"
                            title="Voir les notes">
                        ${moy}/20
                    </button>`;
            } else {
                cellMoy = `<span class="text-gray-300 text-xs italic">—</span>`;
            }
        } else {
            // JSON : calculer depuis notes_raw
            const moy = calculerMoyenneJson(e.notes_raw);
            if (moy !== null) {
                const bg = moy >= 10
                    ? 'bg-green-50 border-green-200 text-green-700'
                    : 'bg-red-50 border-red-200 text-red-600';
                cellMoy = `
                    <span class="font-bold text-xs px-2.5 py-1 rounded-lg border ${bg}"
                          title="Calculé depuis le fichier JSON">
                        ${moy}/20
                        <i class="fas fa-lock text-xs ml-1 opacity-50"></i>
                    </span>`;
            } else {
                cellMoy = `<span class="text-gray-300 text-xs">—</span>`;
            }
        }

        // ── Case à cocher (JSON uniquement) ──────────────────
        const caseCocher = e.source === 'JSON'
            ? `<input type="checkbox"
                      class="checkbox-json w-4 h-4 cursor-pointer accent-blue-500"
                      value="${esc(e.numero)}"
                      onchange="majBoutonImport()"
                      title="Cocher pour importer en base">`
            : '';

        // ── Boutons d'action ──────────────────────────────────
        const actions = e.source === 'DB' && e.id
            ? `<div class="flex gap-1.5 items-center">
                   <button onclick="ouvrirModaleEdit(${e.id})"
                           class="w-8 h-8 rounded-lg bg-blue-50 text-blue-500
                                  hover:bg-blue-100 transition flex items-center justify-center"
                           title="Modifier / Voir les notes">
                       <i class="fas fa-edit text-xs"></i>
                   </button>
                   <button onclick="confirmerArchivage(${e.id})"
                           class="w-8 h-8 rounded-lg bg-red-50 text-red-400
                                  hover:bg-red-100 transition flex items-center justify-center"
                           title="Archiver">
                       <i class="fas fa-archive text-xs"></i>
                   </button>
               </div>`
            : `<span class="text-gray-300 text-xs italic">lecture seule</span>`;

        // ── Classe badge ─────────────────────────────────────
        const classeBadge = e.classe
            ? `<span class="px-2.5 py-0.5 bg-indigo-50 text-indigo-600 border
                            border-indigo-100 rounded-lg text-xs font-medium">
                   ${esc(e.classe)}
               </span>`
            : `<span class="text-gray-300 text-xs">—</span>`;

        // Animation décalée par index
        const delay = `style="animation-delay:${index * 30}ms"`;

        return `
        <tr class="tr-etudiant border-b border-gray-50 fade-in" ${delay}>
            <td class="px-4 py-3">${caseCocher}</td>
            <td class="px-4 py-3">${badge}</td>
            <td class="px-4 py-3 font-mono text-xs text-gray-500 cell-edit"
                ondblclick="editerCellule(this, ${e.id || 'null'}, 'numero')"
                title="${e.source === 'DB' ? 'Double-clic pour modifier' : ''}">
                ${esc(e.numero)}
            </td>
            <td class="px-4 py-3 text-xs text-gray-500 cell-edit"
                ondblclick="editerCellule(this, ${e.id || 'null'}, 'code')"
                title="${e.source === 'DB' ? 'Double-clic pour modifier' : ''}">
                ${esc(e.code)}
            </td>
            <td class="px-4 py-3 font-semibold text-gray-800 cell-edit"
                ondblclick="editerCellule(this, ${e.id || 'null'}, 'nom')"
                title="${e.source === 'DB' ? 'Double-clic pour modifier' : ''}">
                ${esc(e.nom)}
            </td>
            <td class="px-4 py-3 text-gray-600 cell-edit"
                ondblclick="editerCellule(this, ${e.id || 'null'}, 'prenom')"
                title="${e.source === 'DB' ? 'Double-clic pour modifier' : ''}">
                ${esc(e.prenom)}
            </td>
            <td class="px-4 py-3">${classeBadge}</td>
            <td class="px-4 py-3">${cellMoy}</td>
            <td class="px-4 py-3">${actions}</td>
        </tr>`;

    }).join('');
}

// ════════════════════════════════════════════════════════════
// 5. ÉDITION CELLULE DOUBLE-CLIC
// ════════════════════════════════════════════════════════════

/**
 * Active l'édition inline d'une cellule.
 *  - Entrée → sauvegarde via PUT /students/{id}
 *  - Échap  → annule, restaure le texte original
 *  - Blur   → annule si on clique ailleurs
 */
function editerCellule(td, etudiantId, champ) {
    if (!etudiantId) return; // JSON non éditable

    const valeurOriginale = td.textContent.trim();

    td.innerHTML = `
        <input type="text"
               value="${esc(valeurOriginale)}"
               class="cell-input"
               title="Entrée = sauvegarder | Échap = annuler">`;

    const input = td.querySelector('input');
    input.focus();
    input.select();

    input.addEventListener('keydown', async (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const nouvelleValeur = input.value.trim();
            if (!nouvelleValeur || nouvelleValeur === valeurOriginale) {
                td.textContent = valeurOriginale; return;
            }
            const res = await modifierEtudiant(etudiantId, { [champ]: nouvelleValeur });
            if (res.success) {
                td.textContent = nouvelleValeur;
                toast('✅ Modification sauvegardée', 'ok');
                chargerEtudiants();
            } else {
                td.textContent = valeurOriginale;
                toast(res.message || 'Erreur', 'err');
            }
        }
        if (e.key === 'Escape') td.textContent = valeurOriginale;
    });

    input.addEventListener('blur', () => {
        setTimeout(() => {
            if (td.querySelector('input')) td.textContent = valeurOriginale;
        }, 150);
    });
}

// ════════════════════════════════════════════════════════════
// 6. PAGINATION NUMÉROTÉE
// ════════════════════════════════════════════════════════════

/** Met à jour compteur, boutons Préc/Suiv et numéros de page cliquables. */
function majPagination() {
    const totalPages = Math.max(1, Math.ceil(total / limit));

    document.getElementById('totalInfo').innerHTML =
        `<i class="fas fa-users mr-1"></i>${total} étudiant(s)`;

    const btnPrev = document.getElementById('btnPrev');
    const btnNext = document.getElementById('btnNext');
    if (btnPrev) btnPrev.disabled = page <= 1;
    if (btnNext) btnNext.disabled = page >= totalPages;

    // Numéros de page
    const nav  = document.getElementById('numPages');
    if (!nav) return;
    nav.innerHTML = '';

    let debut = Math.max(1, page - 2);
    let fin   = Math.min(totalPages, page + 2);
    if (fin - debut < 4) {
        if (debut === 1) fin   = Math.min(totalPages, 5);
        else             debut = Math.max(1, fin - 4);
    }

    if (debut > 1) {
        nav.innerHTML += btnNumPage(1);
        if (debut > 2) nav.innerHTML += `<span class="px-1 text-gray-300">…</span>`;
    }
    for (let i = debut; i <= fin; i++) nav.innerHTML += btnNumPage(i);
    if (fin < totalPages) {
        if (fin < totalPages - 1) nav.innerHTML += `<span class="px-1 text-gray-300">…</span>`;
        nav.innerHTML += btnNumPage(totalPages);
    }
}

function btnNumPage(n) {
    const actif = n === page;
    const cls   = actif
        ? 'bg-blue-500 text-white border-blue-500 shadow-sm'
        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50';
    return `<button onclick="allerPage(${n})"
                    class="w-9 h-9 border rounded-lg text-sm font-medium ${cls} transition">
                ${n}
            </button>`;
}

function allerPage(n) { page = n; chargerEtudiants(); }
function pageNext()   { page++; chargerEtudiants(); }
function pagePrev()   { if (page > 1) { page--; chargerEtudiants(); } }

// ════════════════════════════════════════════════════════════
// 7. IMPORT JSON DEPUIS LA LISTE PRINCIPALE
// ════════════════════════════════════════════════════════════

/** Affiche/masque le bouton import selon les cases cochées. */
function majBoutonImport() {
    const cases    = document.querySelectorAll('.checkbox-json:checked');
    const btn      = document.getElementById('btnImportListe');
    const compteur = document.getElementById('compteurCoches');
    if (!btn) return;
    if (cases.length > 0) {
        btn.classList.remove('hidden');
        if (compteur) compteur.textContent = cases.length;
    } else {
        btn.classList.add('hidden');
    }
}

/** Importe les lignes JSON sélectionnées vers PostgreSQL. */
async function importerSelection() {
    const cases   = document.querySelectorAll('.checkbox-json:checked');
    const numeros = Array.from(cases).map(cb => cb.value);
    if (numeros.length === 0) { toast('Sélectionnez au moins une ligne JSON', 'err'); return; }

    const btn = document.getElementById('btnImportListe');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i>Import...'; }

    const res = await importerEtudiants(numeros);

    if (btn) {
        btn.disabled  = false;
        btn.innerHTML = `<i class="fas fa-database mr-2"></i>Importer (<span id="compteurCoches">0</span>)`;
    }

    if (res.success) {
        let msg = '';
        if (res.importes?.length) msg += `✅ ${res.importes.length} importé(s). `;
        if (res.ignores?.length)  msg += `⚠️ ${res.ignores.length} doublon(s). `;
        toast(msg || 'Import terminé', 'ok');
        page = 1; chargerEtudiants();
    } else {
        toast(res.message || "Erreur d'importation", 'err');
    }
}

// ════════════════════════════════════════════════════════════
// 8. ARCHIVAGE
// ════════════════════════════════════════════════════════════

async function confirmerArchivage(id) {
    if (!confirm('Archiver cet étudiant ?\nIl restera consultable dans la page Archives.')) return;
    const res = await archiverEtudiant(id);
    toast(res.success ? '✅ Étudiant archivé' : res.message, res.success ? 'ok' : 'err');
    if (res.success) chargerEtudiants();
}

// ════════════════════════════════════════════════════════════
// 9. FORMULAIRE D'AJOUT
// ════════════════════════════════════════════════════════════

function toggleForm() {
    const div  = document.getElementById('formContenu');
    const icon = document.getElementById('formIcon');
    div.classList.toggle('hidden');
    icon.style.transform = div.classList.contains('hidden') ? 'rotate(-90deg)' : 'rotate(0deg)';
}

/** Ajoute un bloc matière avec select (options depuis listeMatieres). */
function ajouterLigneMatiere() {
    const id  = ++compteurMatieres;
    const div = document.createElement('div');
    div.id    = `mat-${id}`;
    div.className = 'border border-gray-200 rounded-xl p-4 bg-gray-50 relative slide-in';

    // Options du select depuis la DB
    const options = listeMatieres.map(m =>
        `<option value="${m.nom}">${m.nom}</option>`
    ).join('');

    div.innerHTML = `
        <button onclick="document.getElementById('mat-${id}').remove()"
                class="absolute top-3 right-3 w-7 h-7 bg-red-50 text-red-400
                       hover:bg-red-100 rounded-lg flex items-center justify-center transition"
                title="Supprimer cette matière">
            <i class="fas fa-times text-xs"></i>
        </button>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
            <div>
                <label class="text-xs font-semibold text-gray-600 mb-1.5 block">
                    Matière <span class="text-red-400">*</span>
                </label>
                <select id="mat-nom-${id}"
                        class="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm
                               bg-white focus:outline-none focus:ring-2 focus:ring-blue-300 cursor-pointer">
                    <option value="">-- Choisir une matière --</option>
                    ${options}
                </select>
            </div>
            <div>
                <label class="text-xs font-semibold text-gray-600 mb-1.5 block">
                    Note d'examen (0–20)
                </label>
                <input id="mat-examen-${id}" type="number" min="0" max="20" step="0.25"
                       placeholder="ex: 14"
                       class="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm
                              bg-white focus:outline-none focus:ring-2 focus:ring-blue-300"
                       oninput="previewMoyenne(${id})">
            </div>
        </div>

        <div>
            <div class="flex justify-between items-center mb-2">
                <label class="text-xs font-semibold text-gray-600">Devoirs</label>
                <button onclick="ajouterDevoir(${id})"
                        class="text-xs text-blue-600 bg-blue-50 border border-blue-200
                               rounded-lg px-3 py-1 hover:bg-blue-100 transition">
                    <i class="fas fa-plus mr-1"></i>Ajouter
                </button>
            </div>
            <div id="devoirs-${id}" class="space-y-2"></div>
        </div>

        <div class="mt-3 pt-2 border-t border-gray-200 text-xs text-gray-400">
            Moy. estimée :
            <span id="preview-moy-${id}" class="font-bold text-blue-500 text-sm">—</span>
        </div>
    `;
    document.getElementById('matieresContainer').appendChild(div);
}

/** Ajoute un champ de devoir dans un bloc matière. */
function ajouterDevoir(matId) {
    const container = document.getElementById(`devoirs-${matId}`);
    const num       = container.children.length + 1;
    const d         = document.createElement('div');
    d.className     = 'flex gap-2 items-center slide-in';
    d.innerHTML     = `
        <input type="text" value="Devoir ${num}" data-role="nom-devoir"
               class="flex-1 border border-gray-200 rounded-xl px-3 py-1.5 text-sm
                      bg-white focus:outline-none focus:ring-1 focus:ring-blue-300">
        <input type="number" min="0" max="20" step="0.25" data-role="val-devoir"
               placeholder="/20"
               class="w-24 border border-gray-200 rounded-xl px-3 py-1.5 text-sm
                      bg-white focus:outline-none focus:ring-1 focus:ring-blue-300"
               oninput="previewMoyenne(${matId})">
        <button onclick="this.parentElement.remove(); previewMoyenne(${matId})"
                class="w-7 h-7 bg-red-50 text-red-400 hover:bg-red-100
                       rounded-lg flex items-center justify-center transition">
            <i class="fas fa-times text-xs"></i>
        </button>`;
    container.appendChild(d);
}

/** Calcule et affiche la moyenne estimée en temps réel. */
function previewMoyenne(matId) {
    const examVal = document.getElementById(`mat-examen-${matId}`)?.value;
    const examen  = examVal !== '' ? parseFloat(examVal) : null;
    const inputs  = document.getElementById(`devoirs-${matId}`)
                            .querySelectorAll('[data-role="val-devoir"]');
    const devoirs = Array.from(inputs).map(i => parseFloat(i.value))
                         .filter(v => !isNaN(v) && v >= 0 && v <= 20);

    let moy = null;
    if (devoirs.length > 0 && examen !== null) {
        moy = ((devoirs.reduce((a,b)=>a+b,0)/devoirs.length + examen) / 2).toFixed(2);
    } else if (devoirs.length > 0) {
        moy = (devoirs.reduce((a,b)=>a+b,0)/devoirs.length).toFixed(2);
    } else if (examen !== null) {
        moy = parseFloat(examen).toFixed(2);
    }
    document.getElementById(`preview-moy-${matId}`).textContent = moy ? `${moy}/20` : '—';
}

/** Soumet le formulaire d'ajout. */
async function soumettreFormulaire() {
    const nom    = document.getElementById('fNom').value.trim().toUpperCase();
    const prenom = document.getElementById('fPrenom').value.trim();
    const numero = document.getElementById('fNumero').value.trim().toUpperCase();
    const code   = document.getElementById('fCode').value.trim().toUpperCase();
    const date   = document.getElementById('fDate').value || '2000-01-01';
    const classe = document.getElementById('fClasse').value;

    // ── Validation ───────────────────────────────────────────
    if (!nom)              { toast('❌ Nom obligatoire', 'err');         return; }
    if (!prenom)           { toast('❌ Prénom obligatoire', 'err');      return; }
    if (numero.length !== 7) { toast('❌ Numéro : 7 caractères exactement', 'err'); return; }
    if (!/^[A-Za-z]{3}[0-9]{3}$/.test(code)) {
        toast('❌ Code invalide — ex: AAD004 (3 lettres + 3 chiffres)', 'err'); return;
    }
    if (!classe) { toast('❌ Choisissez une classe', 'err'); return; }

    // ── Récupérer les matières ───────────────────────────────
    const matieres = [];
    document.querySelectorAll('#matieresContainer > div[id^="mat-"]').forEach(div => {
        const idMat  = div.id.replace('mat-', '');
        const nomMat = document.getElementById(`mat-nom-${idMat}`)?.value.trim();
        if (!nomMat) return;
        const examEl = document.getElementById(`mat-examen-${idMat}`);
        const examen = examEl?.value !== '' ? parseFloat(examEl.value) : null;
        const notes_devoir = [];
        const nomEls = div.querySelectorAll('[data-role="nom-devoir"]');
        div.querySelectorAll('[data-role="val-devoir"]').forEach((el, i) => {
            const v = parseFloat(el.value);
            if (!isNaN(v) && v >= 0 && v <= 20)
                notes_devoir.push({ valeur: v, nom: nomEls[i]?.value.trim() || `Devoir ${i+1}` });
        });
        matieres.push({ nom_matiere: nomMat, notes_devoir, note_examen: examen });
    });

    toast('⏳ Enregistrement...', 'ok');
    const res = await creerEtudiant({ nom, prenom, numero, code, date_naissance: date, classe, matieres });

    if (res.success) {
        toast(`✅ ${nom} ${prenom} ajouté !`, 'ok');
        ['fNom','fPrenom','fNumero','fCode','fDate'].forEach(id => {
            const el = document.getElementById(id); if (el) el.value = '';
        });
        document.getElementById('fClasse').value = '';
        document.getElementById('matieresContainer').innerHTML = '';
        compteurMatieres = 0;
        page = 1; chargerEtudiants();
    } else {
        const msg = res.detail
            ? (Array.isArray(res.detail) ? res.detail.map(d=>d.msg).join(' | ') : String(res.detail))
            : (res.message || 'Erreur inconnue');
        toast(`❌ ${msg}`, 'err');
    }
}

// ════════════════════════════════════════════════════════════
// 10. MODALE D'ÉDITION — interface redessinée
// ════════════════════════════════════════════════════════════

/** Ouvre la modale et charge en parallèle : étudiant + notes + classes. */
async function ouvrirModaleEdit(id) {
    const modale  = document.getElementById('modaleEdit');
    const contenu = document.getElementById('modaleContenu');
    modale.classList.remove('hidden');

    contenu.innerHTML = `
        <div class="flex flex-col items-center py-16 text-gray-400">
            <i class="fas fa-spinner fa-spin text-4xl mb-4 text-blue-300"></i>
            <p class="text-sm">Chargement des données...</p>
        </div>`;

    const [resEt, resNotes, resClasses] = await Promise.all([
        getEtudiant(id), getNotes(id), getClasses()
    ]);

    if (!resEt.success) {
        contenu.innerHTML = `
            <p class="text-red-500 text-center py-10">
                <i class="fas fa-exclamation-triangle mr-2"></i>
                Impossible de charger cet étudiant
            </p>`;
        return;
    }

    const e       = resEt.data;
    const notes   = resNotes.success ? resNotes.data : { matieres: [], moyenne_generale: 0 };
    const classes = resClasses.success ? resClasses.data : [];

    const optClasses = classes.map(c =>
        `<option value="${c.nom}" ${c.nom === e.classe ? 'selected':''}>${c.nom}</option>`
    ).join('');

    const colMoyGen = notes.moyenne_generale >= 10
        ? 'from-green-400 to-emerald-500'
        : 'from-red-400 to-rose-500';

    contenu.innerHTML = `

        <!-- ── Carte identité ── -->
        <div class="bg-gradient-to-r from-slate-50 to-blue-50 rounded-2xl p-5 mb-5
                    border border-slate-100">
            <div class="flex items-center gap-4 mb-4">
                <!-- Avatar initiales -->
                <div class="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600
                            flex items-center justify-center text-white font-bold text-xl shadow-md
                            flex-shrink-0">
                    ${esc(e.prenom.charAt(0))}${esc(e.nom.charAt(0))}
                </div>
                <div>
                    <h2 class="text-xl font-bold text-gray-800">
                        ${esc(e.prenom)} ${esc(e.nom)}
                    </h2>
                    <div class="flex gap-2 mt-1 flex-wrap">
                        <span class="text-xs bg-indigo-100 text-indigo-600 px-2.5 py-0.5
                                     rounded-full border border-indigo-200 font-medium">
                            ${esc(e.classe || '—')}
                        </span>
                        <span class="text-xs bg-gray-100 text-gray-500 px-2.5 py-0.5
                                     rounded-full font-mono">
                            ${esc(e.numero)}
                        </span>
                        <span class="text-xs bg-gray-100 text-gray-500 px-2.5 py-0.5 rounded-full">
                            ${esc(e.code)}
                        </span>
                    </div>
                </div>
                <!-- Moyenne générale -->
                <div class="ml-auto text-center flex-shrink-0">
                    <div class="bg-gradient-to-br ${colMoyGen} rounded-2xl px-5 py-3 shadow-md">
                        <div class="text-white text-2xl font-black">${notes.moyenne_generale}</div>
                        <div class="text-white text-xs opacity-80 font-medium">/20</div>
                    </div>
                    <p class="text-xs text-gray-400 mt-1">Moy. générale</p>
                </div>
            </div>
        </div>

        <!-- ── Onglets ── -->
        <div class="flex gap-2 mb-5">
            <button id="tab-infos"
                    onclick="afficherTab('infos')"
                    class="flex-1 py-2.5 rounded-xl text-sm font-semibold transition
                           bg-blue-500 text-white shadow-sm">
                <i class="fas fa-user mr-1.5"></i>Informations
            </button>
            <button id="tab-notes"
                    onclick="afficherTab('notes')"
                    class="flex-1 py-2.5 rounded-xl text-sm font-semibold transition
                           bg-gray-100 text-gray-600 hover:bg-gray-200">
                <i class="fas fa-chart-bar mr-1.5"></i>
                Notes
                <span class="ml-1 bg-blue-100 text-blue-600 px-1.5 py-0.5 rounded-full text-xs">
                    ${notes.matieres.length}
                </span>
            </button>
        </div>

        <!-- ══ PANNEAU INFOS ══ -->
        <div id="panneau-infos">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
                ${champEdit('eNom',    'Nom',            e.nom)}
                ${champEdit('ePrenom', 'Prénom',         e.prenom)}
                ${champEdit('eNumero', 'Numéro',         e.numero)}
                ${champEdit('eCode',   'Code',           e.code)}
                ${champEdit('eDate',   'Date naissance', e.date_naissance, 'date')}
                <div>
                    <label class="block text-xs font-semibold text-gray-500 mb-1.5
                                  uppercase tracking-wide">Classe</label>
                    <select id="eClasse"
                            class="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm
                                   bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-300
                                   focus:bg-white transition cursor-pointer">
                        ${optClasses}
                    </select>
                </div>
            </div>
            <button onclick="sauvegarderModifications(${id})"
                    class="w-full btn-blue text-white py-3 rounded-xl font-semibold
                           shadow-md flex items-center justify-center gap-2 text-sm">
                <i class="fas fa-save"></i> Sauvegarder les modifications
            </button>
        </div>

        <!-- ══ PANNEAU NOTES ══ -->
        <div id="panneau-notes" class="hidden">

            <!-- Résumé par matière -->
            ${notes.matieres.length === 0
                ? `<div class="text-center py-10 text-gray-400">
                       <i class="fas fa-book-open text-4xl mb-3 block text-gray-200"></i>
                       <p class="text-sm">Aucune note enregistrée</p>
                   </div>`
                : notes.matieres.map(m => bloqMatiere(id, m)).join('')
            }

            <!-- Ajouter une note -->
            <div class="mt-4 bg-gray-50 border border-dashed border-gray-300
                        rounded-2xl p-4">
                <p class="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
                    <i class="fas fa-plus-circle text-green-400 mr-1"></i>
                    Ajouter une note
                </p>
                <div class="grid grid-cols-2 gap-2 mb-3">
                    <input id="nMatiere" type="text" placeholder="Matière"
                           list="listeMatieres"
                           class="col-span-2 border border-gray-200 rounded-xl px-3 py-2 text-sm
                                  bg-white focus:outline-none focus:ring-1 focus:ring-purple-300">
                    <datalist id="listeMatieres">
                        ${notes.matieres.map(m=>`<option value="${esc(m.nom_matiere)}">`).join('')}
                    </datalist>
                    <select id="nType"
                            class="border border-gray-200 rounded-xl px-3 py-2 text-sm
                                   bg-white cursor-pointer">
                        <option value="devoir">Devoir</option>
                        <option value="examen">Examen</option>
                    </select>
                    <input id="nNom" type="text" placeholder="Nom (ex: Devoir 3)"
                           class="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white
                                  focus:outline-none focus:ring-1 focus:ring-purple-300">
                    <input id="nValeur" type="number" min="0" max="20" step="0.25"
                           placeholder="Note /20"
                           class="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white
                                  focus:outline-none focus:ring-1 focus:ring-purple-300">
                </div>
                <button onclick="ajouterNouvelleNote(${id})"
                        class="w-full bg-gradient-to-r from-purple-500 to-violet-600
                               hover:from-purple-600 hover:to-violet-700
                               text-white py-2.5 rounded-xl text-sm font-semibold
                               shadow transition flex items-center justify-center gap-2">
                    <i class="fas fa-plus"></i> Enregistrer la note
                </button>
            </div>
        </div>
    `;
}

/** Construit les champs de formulaire pour les infos de base. */
function champEdit(id, label, valeur, type = 'text') {
    return `
        <div>
            <label class="block text-xs font-semibold text-gray-500 mb-1.5
                          uppercase tracking-wide">${label}</label>
            <input id="${id}" type="${type}" value="${esc(valeur)}"
                   class="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm
                          bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-300
                          focus:bg-white transition">
        </div>`;
}

/** Construit le bloc d'une matière dans la modale. */
function bloqMatiere(etudiantId, m) {
    const col = m.moyenne_matiere >= 10 ? 'bg-green-500' : 'bg-red-500';
    const colT = m.moyenne_matiere >= 10 ? 'text-green-600' : 'text-red-500';

    const lignesDevoirs = m.devoirs.map(d => `
        <div class="flex justify-between items-center py-1.5
                    border-b border-gray-50 last:border-0">
            <span class="text-xs text-gray-600 flex items-center gap-1.5">
                <i class="fas fa-pencil-alt text-blue-300 text-xs"></i>
                ${esc(d.nom)}
            </span>
            <div class="flex items-center gap-2">
                <input type="number" min="0" max="20" step="0.25"
                       value="${d.valeur}"
                       class="w-16 border border-gray-200 rounded-lg px-2 py-1
                              text-xs text-center bg-white focus:outline-none
                              focus:ring-1 focus:ring-blue-300"
                       onchange="modifierNote(${etudiantId},'${esc(m.nom_matiere)}',
                                 '${esc(d.nom)}','devoir',this.value)">
                <button onclick="effacerNote(${etudiantId},${d.note_id})"
                        class="w-6 h-6 bg-red-50 text-red-400 hover:bg-red-100
                               rounded-lg flex items-center justify-center transition">
                    <i class="fas fa-times text-xs"></i>
                </button>
            </div>
        </div>`).join('');

    const ligneExamen = m.examen
        ? `<div class="flex justify-between items-center py-1.5">
               <span class="text-xs text-gray-600 flex items-center gap-1.5">
                   <i class="fas fa-file-alt text-orange-400 text-xs"></i>
                   Examen
               </span>
               <div class="flex items-center gap-2">
                   <input type="number" min="0" max="20" step="0.25"
                          value="${m.examen.valeur}"
                          class="w-16 border border-gray-200 rounded-lg px-2 py-1
                                 text-xs text-center bg-white focus:outline-none
                                 focus:ring-1 focus:ring-orange-300"
                          onchange="modifierNote(${etudiantId},'${esc(m.nom_matiere)}',
                                    'Examen','examen',this.value)">
                   <button onclick="effacerNote(${etudiantId},${m.examen.note_id})"
                           class="w-6 h-6 bg-red-50 text-red-400 hover:bg-red-100
                                  rounded-lg flex items-center justify-center transition">
                       <i class="fas fa-times text-xs"></i>
                   </button>
               </div>
           </div>`
        : `<p class="text-xs text-gray-400 italic py-1">
               Pas d'examen —
               <button onclick="ajouterNoteRapide(${etudiantId},'${esc(m.nom_matiere)}','examen')"
                       class="text-blue-400 hover:underline">Ajouter</button>
           </p>`;

    const moyDev = m.moyenne_devoirs !== null && m.moyenne_devoirs !== undefined
        ? `${m.moyenne_devoirs}/20` : '—';

    return `
        <div class="note-card bg-white rounded-xl p-4 mb-3 border border-gray-100 shadow-sm">
            <div class="flex justify-between items-center mb-3">
                <div class="flex items-center gap-2">
                    <div class="w-2 h-8 rounded-full ${col}"></div>
                    <span class="font-semibold text-gray-800">${esc(m.nom_matiere)}</span>
                </div>
                <div class="text-right">
                    <div class="text-xs text-gray-400">Moy. devoirs : ${moyDev}</div>
                    <div class="font-bold ${colT} text-base">${m.moyenne_matiere}/20</div>
                </div>
            </div>
            ${lignesDevoirs}
            ${ligneExamen}
            <button onclick="ajouterNoteRapide(${etudiantId},'${esc(m.nom_matiere)}','devoir')"
                    class="mt-2 text-xs text-blue-400 hover:text-blue-600 hover:underline
                           flex items-center gap-1">
                <i class="fas fa-plus text-xs"></i> Ajouter un devoir
            </button>
        </div>`;
}

/** Affiche un onglet (infos ou notes) dans la modale. */
function afficherTab(tab) {
    const isInfos = tab === 'infos';
    document.getElementById('panneau-infos').classList.toggle('hidden', !isInfos);
    document.getElementById('panneau-notes').classList.toggle('hidden',  isInfos);

    const tabInfos = document.getElementById('tab-infos');
    const tabNotes = document.getElementById('tab-notes');

    tabInfos.className = `flex-1 py-2.5 rounded-xl text-sm font-semibold transition
        ${isInfos ? 'bg-blue-500 text-white shadow-sm' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`;
    tabNotes.className = `flex-1 py-2.5 rounded-xl text-sm font-semibold transition
        ${!isInfos ? 'bg-blue-500 text-white shadow-sm' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`;
}

function fermerModale() {
    document.getElementById('modaleEdit').classList.add('hidden');
}

async function sauvegarderModifications(id) {
    const data = {
        nom:            document.getElementById('eNom').value.trim().toUpperCase(),
        prenom:         document.getElementById('ePrenom').value.trim(),
        numero:         document.getElementById('eNumero').value.trim().toUpperCase(),
        code:           document.getElementById('eCode').value.trim().toUpperCase(),
        date_naissance: document.getElementById('eDate').value,
        classe:         document.getElementById('eClasse').value,
    };
    const res = await modifierEtudiant(id, data);
    toast(res.success ? '✅ Modifications sauvegardées' : (res.message || 'Erreur'),
          res.success ? 'ok' : 'err');
    if (res.success) chargerEtudiants();
}

async function modifierNote(etudiantId, nomMatiere, nomEval, type, valeur) {
    const v = parseFloat(valeur);
    if (isNaN(v) || v < 0 || v > 20) { toast('Note entre 0 et 20', 'err'); return; }
    const res = await sauvegarderNote(etudiantId, {
        nom_matiere: nomMatiere, nom_evaluation: nomEval,
        type_evaluation: type, valeur: v
    });
    if (res.success) { ouvrirModaleEdit(etudiantId); chargerEtudiants(); }
    else toast(res.message || 'Erreur', 'err');
}

async function ajouterNoteRapide(etudiantId, nomMatiere, type) {
    const nom    = prompt(`Nom (${type === 'examen' ? 'Examen' : 'Devoir'}) :`,
                          type === 'examen' ? 'Examen' : 'Devoir');
    if (!nom) return;
    const valeur = parseFloat(prompt('Note (0–20) :'));
    if (isNaN(valeur) || valeur < 0 || valeur > 20) { toast('Note invalide', 'err'); return; }
    const res = await sauvegarderNote(etudiantId, {
        nom_matiere: nomMatiere, nom_evaluation: nom, type_evaluation: type, valeur
    });
    toast(res.success ? '✅ Note ajoutée' : (res.message || 'Erreur'), res.success ? 'ok' : 'err');
    if (res.success) { ouvrirModaleEdit(etudiantId); chargerEtudiants(); }
}

async function ajouterNouvelleNote(etudiantId) {
    const matiere = document.getElementById('nMatiere').value.trim();
    const type    = document.getElementById('nType').value;
    const nom     = document.getElementById('nNom').value.trim();
    const valeur  = parseFloat(document.getElementById('nValeur').value);
    if (!matiere) { toast('Indiquez la matière', 'err');       return; }
    if (!nom)     { toast('Indiquez le nom de la note', 'err'); return; }
    if (isNaN(valeur) || valeur < 0 || valeur > 20) { toast('Note entre 0 et 20', 'err'); return; }
    const res = await sauvegarderNote(etudiantId, {
        nom_matiere: matiere, nom_evaluation: nom, type_evaluation: type, valeur
    });
    toast(res.success ? '✅ Note enregistrée' : (res.message || 'Erreur'), res.success ? 'ok' : 'err');
    if (res.success) { ouvrirModaleEdit(etudiantId); chargerEtudiants(); }
}

async function effacerNote(etudiantId, noteId) {
    if (!confirm('Supprimer cette note ?')) return;
    const res = await supprimerNote(etudiantId, noteId);
    toast(res.success ? '✅ Note supprimée' : (res.message || 'Erreur'), res.success ? 'ok' : 'err');
    if (res.success) { ouvrirModaleEdit(etudiantId); chargerEtudiants(); }
}

// ════════════════════════════════════════════════════════════
// 11. UTILITAIRES
// ════════════════════════════════════════════════════════════

/** Échappe les caractères HTML (sécurité XSS). */
function esc(s) {
    return String(s || '')
        .replace(/&/g,'&amp;').replace(/</g,'&lt;')
        .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

/**
 * Affiche une notification toast en bas à droite.
 * @param {string} msg  - Message
 * @param {string} type - 'ok' (vert) | 'err' (rouge)
 */
function toast(msg, type = 'ok') {
    const ancien = document.getElementById('toast-notif');
    if (ancien) ancien.remove();

    const el     = document.createElement('div');
    el.id        = 'toast-notif';
    el.className = `fixed bottom-6 right-6 z-50 px-5 py-3 rounded-2xl shadow-xl
                    text-white text-sm font-medium max-w-sm flex items-center gap-3
                    ${type === 'ok' ? 'bg-gradient-to-r from-green-500 to-emerald-500'
                                    : 'bg-gradient-to-r from-red-500 to-rose-500'}`;
    el.innerHTML = `
        <i class="fas ${type === 'ok' ? 'fa-check-circle' : 'fa-exclamation-circle'} text-lg"></i>
        <span>${msg}</span>`;
    document.body.appendChild(el);

    setTimeout(() => {
        el.style.opacity  = '0';
        el.style.transform = 'translateY(8px)';
        setTimeout(() => { if (el.parentNode) el.remove(); }, 300);
    }, 3500);
}