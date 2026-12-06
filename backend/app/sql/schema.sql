-- ============================================================
-- SCHEMA.SQL — Tables de la base project_gestion_donnees_etudiantes
-- Exécuter : sudo -u postgres psql -d project_gestion_donnees_etudiantes -f schema.sql
-- (lancé automatiquement par setup.sh)
--
-- IF NOT EXISTS : on peut relancer ce fichier sans perdre les données.
-- ============================================================

-- Classes
CREATE TABLE IF NOT EXISTS classes (
    id         SERIAL PRIMARY KEY,
    nom_classe VARCHAR(50) NOT NULL UNIQUE
);

-- Étudiants
CREATE TABLE IF NOT EXISTS etudiants (
    id             SERIAL PRIMARY KEY,
    code           VARCHAR(10)  NOT NULL,
    numero         VARCHAR(20)  NOT NULL UNIQUE,
    nom            VARCHAR(100) NOT NULL,
    prenom         VARCHAR(100) NOT NULL,
    date_naissance DATE,
    classe_id      INTEGER REFERENCES classes(id),
    source         VARCHAR(10)  NOT NULL DEFAULT 'DB' CHECK (source IN ('DB','JSON')),
    archived       BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at     TIMESTAMP    DEFAULT NOW()
);

-- Matières (créées aussi automatiquement à l'ajout d'une note)
CREATE TABLE IF NOT EXISTS matieres (
    id          SERIAL PRIMARY KEY,
    nom_matiere VARCHAR(100) NOT NULL UNIQUE
);

-- Notes (devoirs + examens)
-- type_evaluation : 'devoir' | 'examen'
CREATE TABLE IF NOT EXISTS notes (
    id              SERIAL PRIMARY KEY,
    etudiant_id     INTEGER      NOT NULL REFERENCES etudiants(id) ON DELETE CASCADE,
    matiere_id      INTEGER      NOT NULL REFERENCES matieres(id)  ON DELETE CASCADE,
    nom_evaluation  VARCHAR(100) NOT NULL,
    type_evaluation VARCHAR(10)  NOT NULL CHECK (type_evaluation IN ('devoir','examen')),
    valeur          NUMERIC(5,2) NOT NULL CHECK (valeur >= 0 AND valeur <= 20),
    created_at      TIMESTAMP    DEFAULT NOW(),
    UNIQUE (etudiant_id, matiere_id, nom_evaluation)
);

CREATE INDEX IF NOT EXISTS idx_etudiants_numero   ON etudiants(numero);
CREATE INDEX IF NOT EXISTS idx_etudiants_archived ON etudiants(archived);
CREATE INDEX IF NOT EXISTS idx_notes_etudiant     ON notes(etudiant_id);
CREATE INDEX IF NOT EXISTS idx_notes_matiere      ON notes(matiere_id);

-- Classes présentes dans backend/data/valides.json
-- (les classes ne sont PAS créées automatiquement par le backend)
INSERT INTO classes (nom_classe) VALUES
    ('6emeA'),('6emeB'),('6emeD'),
    ('5emeA'),('5emeB'),('5emeC'),
    ('4emeA'),('4emeB'),
    ('3emeA'),('3emeB'),('3emeC'),('3emeD')
ON CONFLICT DO NOTHING;
