# Mise en service sur Cloudflare

Le site est prévu pour un usage privé. Les photos traitées avec FLUX sont transmises à Workers AI et ne sont pas stockées par l’application. LaMa fonctionne dans votre navigateur.

## 1. Base D1 (compteur du budget)

1. Tableau de bord Cloudflare > Storage & Databases > D1 > Create, nom : `home-staging-budget`.
2. Copiez l’identifiant de la base et ajoutez-le dans `wrangler.jsonc`, sous `database_name` :

   ```jsonc
   "database_name": "home-staging-budget",
   "database_id": "identifiant-copié"
   ```

La table se crée seule au premier appel. Sans base, toutes les routes FLUX refusent de générer. LaMa continue de fonctionner.

## 2. Mot de passe

Dans le Worker : Settings > Variables and Secrets > ajoutez le secret `APP_PASSWORD` (ou `npx wrangler secret put APP_PASSWORD`). Choisissez un mot de passe fort et ne l’écrivez jamais dans le dépôt. Un secret déjà en place est conservé.

## 3. Budget quotidien

`FLUX_DAILY_BUDGET` dans `wrangler.jsonc`, 200 unités par défaut. FLUX 4B coûte 1 unité par génération et FLUX 9B 13 unités. Un retrait de meubles compte une génération par objet. En qualité standard, un objet resté en place peut donner lieu à un second essai, soit 1 unité de plus, si le budget le permet. Le compteur repart à zéro à minuit UTC. Modifiez la valeur dans le fichier : un changement fait dans le tableau de bord est écrasé au déploiement suivant.

Ces unités sont propres à l’application. Elles ne correspondent ni aux neurones ni aux euros facturés par Cloudflare.

## 4. Photos d’exemple

Ajoutez deux photos de la même pièce, au même cadrage et aux mêmes dimensions :

- `public/exemples/avant.jpg` : photo d’origine ;
- `public/exemples/apres.jpg` : résultat téléchargé depuis l’application, avec sa mention « Image modifiée par IA », converti en JPEG.

Tant que les deux fichiers ne sont pas présents, le haut de page affiche un dessin neutre.

## 5. Déploiement

Workers & Pages > Create > Import repository, racine du dépôt, commande de déploiement `npx wrangler deploy`. Aucune commande de build n’est nécessaire.

## Vérifications

```sh
npm install
npm test               # Worker, budget, recadrage, couleur et raccord, LaMa
npm run build          # compilation sans déploiement
npm run test:browser   # parcours complet avec modèles simulés (Playwright requis)
```
