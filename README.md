# Claude Wrapped FR

> **Reçois les prochains outils Advisia → https://advisia.agency/claude-wrapped**

Ton année avec Claude Code, racontée façon Spotify Wrapped, en français. Tes heures avec Claude face aux heures où Claude a travaillé pour toi (souvent presque le double), tes jours actifs, ta plus longue série, tes commits, tes lignes de code, tes tokens, ton modèle préféré et ce que ton année aurait coûté au prix de l’API. Une story animée avec sa musique, un quiz, et une carte récap à poster.

Présenté par [Advisia](https://advisia.agency/claude-wrapped). Projet non officiel, non affilié à Anthropic ni à Spotify.

## Installer et lancer en 30 secondes

Il te faut :

- [Claude Code](https://claude.com/claude-code) ;
- Node 18 ou plus récent (vérifie avec `node --version`, sinon installe-le depuis [nodejs.org](https://nodejs.org)).

Ouvre Claude Code et colle cette phrase :

```
Installe le skill Claude Wrapped FR depuis https://github.com/AdvisiaAgence/claude-wrapped-fr dans ~/.claude/skills, puis lance /claude-wrapped
```

Claude installe le skill, lit ton historique, génère la page et l’ouvre dans ton navigateur. Monte le son et fais défiler.

Les fois suivantes, tape simplement `/claude-wrapped` dans Claude Code.

### Sans passer par Claude

Mac ou Linux :

```bash
git clone https://github.com/AdvisiaAgence/claude-wrapped-fr ~/.claude/skills/claude-wrapped-fr
node ~/.claude/skills/claude-wrapped-fr/scripts/wrapped.mjs
```

Windows (PowerShell) :

```powershell
git clone https://github.com/AdvisiaAgence/claude-wrapped-fr "$env:USERPROFILE\.claude\skills\claude-wrapped-fr"
node "$env:USERPROFILE\.claude\skills\claude-wrapped-fr\scripts\wrapped.mjs"
```

## Deux versions

- **Version partage (par défaut)** : rien de personnel à l’écran. Pas de premier prompt, pas de noms de projets, pas de chemins, pas de prénom deviné. Un gros chiffre animé par diapositive, avec le duel « tes heures contre celles de Claude », idéal pour filmer ton écran ou poster la carte récap. Fichier `~/claude-wrapped/claude-wrapped-<année>.html`.
- **Version complète** (`--complet`) : ajoute ta personnalité Claude, ton premier prompt de l’année, tes projets phares, tes genres, tes langages, ton horloge Claude et les petits détails (« s’il te plaît », Échap…). À garder pour toi. Fichier `~/claude-wrapped/claude-wrapped-<année>-complet.html`.

Options : `--complet`, `--name Camille` (prénom affiché), `--year 2025`, `--chat <export claude.ai .zip>`, `--out <dossier>`, `--no-open`.

Commandes dans la story : touche à droite pour avancer, à gauche pour reculer, maintiens pour mettre en pause. Au clavier : flèches, espace, `p` (pause), `m` (son).

## Confidentialité

- Tout tourne sur ton ordinateur. Le script lit `~/.claude/projects`, `~/.claude/history.jsonl` et `~/.claude/stats-cache.json`, et n’écrit que dans `~/claude-wrapped/`.
- Rien n’est envoyé : pas d’API, pas de serveur, pas de statistiques d’usage. Seule la police d’écriture est chargée depuis Google Fonts à l’ouverture de la page.
- La version partage et la carte récap n’affichent aucun prompt, nom de projet ni chemin.

## Un historique plus complet

Par défaut, Claude Code efface les sessions de plus de 30 jours. Pour garder une année entière la prochaine fois, ajoute ceci dans `~/.claude/settings.json` :

```json
{ "cleanupPeriodDays": 400 }
```

Tu utilises aussi l’app Claude ? Exporte tes données (claude.ai > Paramètres > Confidentialité > Exporter les données), puis lance avec `--chat <chemin du zip>`.

## Crédits et licence

Adaptation française de [Claude Wrapped](https://github.com/nateherkai/claude-wrapped) créé par **Nate Herk**, sous licence MIT. Le copyright d’origine est conservé dans [`LICENSE`](LICENSE). Cette version ajoute la traduction française, la version partage animée et le moteur de calcul partagé.

Claude et Claude Code sont des marques d’Anthropic. Ce projet n’est ni officiel ni affilié à Anthropic ou à Spotify.
