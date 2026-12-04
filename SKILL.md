---
name: claude-wrapped
description: À utiliser quand quelqu’un tape /claude-wrapped ou demande « claude wrapped », « mon année avec Claude », « mon Wrapped Claude » ou un récap façon Spotify Wrapped de son usage de Claude. Lit l’historique Claude Code local et génère une story animée en français (tes heures face aux heures de travail de Claude, commits, lignes, tokens, modèle préféré, coût au prix de l’API) avec une carte récap à partager. Version partage par défaut, sans rien de personnel. Rien n’est envoyé.
argument-hint: "[--complet] [--name Camille] [--year 2026] [--chat <export claude.ai>]"
---

# Claude Wrapped FR

Adaptation française de Claude Wrapped de Nate Herk (licence MIT), présentée par Advisia. Tout tourne en local, sans clé d’API ni envoi de données.

## Lancer

1. Vérifier Node 18 ou plus : `node --version`. S’il manque, dire d’installer Node LTS depuis nodejs.org et s’arrêter.
2. Lancer la **version partage**, celle par défaut :

   ```bash
   node "<dossier de ce skill>/scripts/wrapped.mjs"
   ```

   - Ne pas ajouter `--complet` sauf si la personne demande explicitement la version complète (premier prompt, projets, petits détails). La version partage n’affiche rien de personnel et peut être filmée ou postée.
   - Passer les options qu’elle donne : `--name <prénom>`, `--year <année>`, `--chat <export claude.ai>`.
   - Un gros historique prend une à deux minutes. Le script affiche sa progression puis le chemin de la page, et l’ouvre dans le navigateur.
3. Lire le JSON écrit à côté de la page (`~/claude-wrapped/claude-wrapped-<année>.json`) et donner un court teaser sans gâcher les révélations : ses heures, et qu’un duel « toi contre Claude » l’attend. Puis donner le chemin de la page et dire de monter le son.
4. Si `coverage.partial` vaut true, le dire en une ligne : Claude Code efface les sessions de plus de 30 jours par défaut, et `"cleanupPeriodDays": 400` dans `~/.claude/settings.json` garde une année complète. Ne pas modifier ses réglages sans qu’elle le demande.
5. Si le script dit qu’il n’y a pas d’historique, la personne a peu utilisé Claude Code sur cet ordinateur. Elle peut ajouter un export claude.ai avec `--chat`.

## Confidentialité

- Lit `~/.claude/projects/**.jsonl`, `~/.claude/history.jsonl` et `~/.claude/stats-cache.json` (ou `CLAUDE_CONFIG_DIR`), plus l’export indiqué. N’écrit que dans `~/claude-wrapped/` (ou `--out`).
- La version partage et la carte récap n’affichent ni prompt, ni nom de projet, ni chemin, ni prénom deviné.
- La version complète (`--complet`) montre le premier prompt de l’année et les noms de projets : à garder pour soi.

## Fichiers

- `scripts/wrapped.mjs` : lit l’historique, lance l’analyse sur plusieurs threads, écrit le JSON et la page.
- `scripts/scan-worker.mjs` et `scripts/core/scan.mjs` : analyse des transcripts Claude Code.
- `scripts/core/compute.mjs` : calcul des statistiques, de la valeur au prix de l’API et de la personnalité.
- `scripts/chat-export.mjs` : lecture de l’export claude.ai.
- `scripts/common.mjs` : règles communes (genres, petits détails, comptage de mots).
- `assets/template.html` : la story, la musique générée en direct et la carte récap.
