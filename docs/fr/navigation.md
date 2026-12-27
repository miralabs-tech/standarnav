# Comment un déplacement est décidé, et ce qui rend un élément navigable

## Comment un déplacement est décidé

Pour une direction, en partant de `document.activeElement` (`src/spatial/spatial.ts`) :

1. **Redirection.** Si l'élément focalisé porte `data-snav-<direction>`, le sélecteur est résolu
   sur tout le document et le déplacement s'arrête là. Un sélecteur qui ne correspond à rien, ou
   dont la première correspondance n'est pas focalisable — désactivée, cachée, inerte — est
   ignoré, et le déplacement passe à l'étape 2 comme si l'attribut était absent. Test : « ignores
   a redirection to a target that cannot take the focus » (`src/spatial/spatial.browser.test.ts`).
2. **Géométrie.** Les candidats sont collectés dans le conteneur déclaré le plus proche. Un
   conteneur imbriqué compte pour un seul candidat, évalué comme un unique rectangle et non comme
   l'ensemble de ses enfants. Le candidat le mieux aligné gagne ; à égalité, l'ordre du DOM
   tranche, parce que les candidats sont collectés dans l'ordre du document et que c'est le
   départage que la spécification demande.
3. **Rebouclage.** Si le conteneur reboucle sur cet axe, le déplacement atterrit sur le bord opposé.
4. **Défilement et nouveau balayage.** Si quelque chose peut encore défiler dans cette direction,
   le moteur fait défiler d'un pas — quatre cinquièmes de la fenêtre du défileur lui-même — et
   réessaie une fois à l'image suivante. Une seule fois, sinon une liste sans fin atteignable
   défilerait jusqu'en bas sur une seule pression.
5. **Sortie.** Le parcours passe au conteneur parent et recommence à l'étape 2 — sauf si le
   conteneur piège, bloque cette direction, ou est la racine. Il est borné à seize niveaux.

Quand le parcours se termine sans rien, `onBoundsHit(direction)` est déclenché et le déplacement
renvoie `false`.

Le navigateur a le dernier mot sur l'atterrissage. Si l'élément choisi ne devient pas l'élément
actif après `focus()`, le moteur n'écrit rien sur lui — `data-snav-focused` reste où il était, et
aucun conteneur ne le mémorise — et, depuis le 2026-09-24, passe au candidat suivant, dans l'ordre
ci-dessus : le meilleur suivant du même conteneur, puis son candidat de rebouclage, le défilement
et nouveau balayage, et le conteneur parent. Une redirection dont la cible refuse passe à l'étape 2
de la même façon. `onBoundsHit` est déclenché quand tous les candidats ont refusé. `onWillMove`
est consulté une fois par candidat essayé, et un veto termine toujours le déplacement. Si le focus
atterrit ailleurs, parce que le propre gestionnaire `focus` d'une application l'a déplacé, le
déplacement s'arrête et renvoie `false`, et le focus reste où l'application l'a mis.
`focus(target)` n'essaie que la cible qu'il nomme. Ce que tous les moteurs refusent n'est pas un
candidat au départ (section suivante) ; restent les refus sur lesquels les moteurs divergent — un
`<embed>` avec un `type` et sans `src` sur chromium et webkit, un `<object>` vide et un lien avec un
`tabindex` dans un hôte d'édition sur firefox (Playwright, 2026-09-24), et une zone de carte
d'image avec `tabindex="-1"` ou d'une carte dont la première image est cachée et une suivante
visible sur chromium et webkit, d'une carte nommée par son seul `id` sur webkit, d'une carte
suivante du même nom sur firefox, et d'une carte et son image dans un même shadow root sur chromium
(Playwright, 2026-09-26). Tests : « reports a move whose target refused the focus as not
made » et le `describe` « spatialPlugin — a refused candidate hands the move on (ADR-0030) »
(`src/spatial/spatial.browser.test.ts`) ; le raisonnement est dans [ADR-0030](../adr/0030-refused-focus-next-candidate.md).

`@standarx/nav/spatial` publie les deux fonctions qui parcourent cette liste — `containerOf` et
`collectNavNodes` — pour qu'un diagnostic évalue exactement ce que le moteur évalue, et non quelque
chose qui y ressemble. Les attributs que le parcours lit sont dans [attributes.md](attributes.md).

## Rendre votre élément navigable

- Le moteur voit ce que la plateforme voit : il collecte les éléments correspondant au sélecteur
  des focalisables — `input`, `select`, `textarea`, `button`, `a[href]`, `area[href]`, `iframe`,
  `object`, `embed`, `audio[controls]`, `video[controls]`, le premier `<summary>` d'un
  `<details>`, `[contenteditable]`, `[tabindex]` (`src/tabbable.ts`). Cette liste est exportée
  sous le nom `FOCUSABLE_SELECTOR`, dont la chaîne a changé le 2026-09-24 : son bras `summary` est
  devenu `details>summary:first-of-type`, et ses bras ont été réordonnés.
- Un `<area href>` de carte d'image est un candidat depuis le 2026-09-26 quand un `<img usemap>`
  qui nomme sa carte par son `name` ou son `id` l'utilise et n'est pas caché ; la première image
  de ce genre dans le document le place. Firefox focalise la zone tant que l'une de ces images est
  visible, chromium et webkit seulement tant que la première du document l'est. Sa place est sa
  forme, `shape` et `coords`, posée sur l'image, et
  non sa propre boîte, que chromium et webkit rapportent vide et firefox égale à toute l'image ;
  webkit teste les coordonnées sur la boîte de contenu de l'image, donc sur une image à bordure ou
  à marge intérieure ses régions sont décalées d'autant vers l'intérieur par rapport à celles du
  moteur. Une zone d'une carte qu'aucune image n'utilise, ou hors de tout `<map>`, n'est pas un
  candidat : aucun moteur ne la focalise. Une zone appartient au conteneur qui tient sa carte, pas
  son image, donc gardez la carte à côté de son image. Quand une zone reçoit le focus, c'est son
  image qui défile jusqu'à la vue. Tests : « keeps an area of an image map in use, and drops one no
  image uses » (`src/tabbable.browser.test.ts`) et le `describe` « spatialPlugin — an image-map
  area is scored by its shape over its image (ADR-0031) » (`src/spatial/spatial.browser.test.ts`) ;
  les mesures de chromium, firefox et webkit sont dans
  [ADR-0031](../adr/0031-image-map-area-candidate.md). Mesuré aussi le 2026-09-26 : un `usemap`
  sans `#` initial ne relie aucune carte sur aucun moteur, et ses zones ne sont pas des
  candidats ; quand CSS redimensionne l'image, aucun moteur ne met les coordonnées à l'échelle,
  et le moteur non plus — elles restent des pixels CSS depuis le coin de l'image ; une seconde
  `<map>` du même nom est un candidat que chromium et webkit focalisent et que firefox refuse,
  laissé à la relance ci-dessus ; une carte et son image dans un même shadow root s'apparient
  (firefox et webkit focalisent la zone, chromium la refuse), tandis qu'une carte dans un shadow
  root dont l'image est dehors, ou une image dedans dont la carte est dehors, ne s'apparie à
  rien — chromium seul focalise les zones de la première. Tests : « pairs an area with an image
  of its own tree, by the map's name or id » (`src/tabbable.browser.test.ts`), « lays the coords
  over an image scaled by CSS as written, unscaled » et « reaches the area of a second map of the
  same name, where the engine focuses it » (`src/spatial/spatial.browser.test.ts`).
- Un `div` avec un `onclick` n'est pas focalisable. Donnez-lui `tabindex="0"`, ou utilisez un vrai
  `button`. Test : « never counts a clickable div without a tabindex, until it is given one »
  (`src/tabbable.browser.test.ts`).
- `[contenteditable]` ne compte que s'il rend l'élément éditable : `contenteditable="false"`, et
  `inherit` ou une valeur invalide sous un parent non éditable, ne sont pas des candidats, puisque
  le navigateur ne les focalise pas non plus. Un hôte d'édition — un élément éditable dont le
  parent ne l'est pas — est un arrêt de tabulation pour `isTabbable` bien que son `tabIndex` vaille
  -1, sauf s'il porte `tabindex="-1"` ; ce qui est éditable à l'intérieur d'un hôte ne l'est pas.
  Tests : « drops a contenteditable attribute that does not make its element editable » et
  « counts an editing host as a Tab stop, and not what is editable inside it »
  (`src/tabbable.browser.test.ts`).
- Dans un hôte d'édition, un lien et un élément qui n'est focalisable que parce qu'il est éditable
  ne sont pas des candidats, sauf s'ils portent un `tabindex` : chromium, firefox et webkit leur
  refusent tous le focus (Playwright, 2026-09-24). Un contrôle de formulaire, un cadre, un objet
  embarqué, un élément média avec contrôles et le résumé d'un `<details>` restent des candidats
  dans un hôte. Un second `<summary>` dans un `<details>`, un autre plus profond et un autre hors
  de tout `<details>` ne sont pas des candidats non plus, pour la même raison. Tests : « drops a
  link and a nested editable of an editing host, unless they carry a tabindex » et « takes only
  the first summary child of a details as focusable » (`src/tabbable.browser.test.ts`).
- `aria-hidden` n'est délibérément **pas** filtré : il cache un élément à un lecteur d'écran, pas
  à la croix directionnelle. `isFocusable` rejette un sélecteur non correspondant, un élément
  désactivé, un élément caché, un élément inerte, et le lien ou l'élément seulement éditable d'un
  hôte ci-dessus, et rien d'autre. Utilisez `data-snav-ignore`, `inert`, ou `display: none`.
- Un hôte focalisable qui contient des éléments focalisables est traversé, jamais visé, quand son
  attribut `tabindex` est négatif ou qu'il est déclaré `data-snav="container"` : le déplacement va
  vers ce qu'il contient, et un conteneur déclaré est abordé selon sa stratégie d'entrée
  ([ADR-0034](../adr/0034-focusable-host-entered-not-landed-on.md)). Un composite défilant, comme un
  groupe de boutons à bascule ou une liste d'onglets munie de `tabindex="-1"` pour que Firefox ne
  fasse pas de la boîte qui déborde un arrêt de tabulation, n'a besoin de rien d'autre ; ajoutez
  `data-snav="container"` pour lui donner une stratégie d'entrée. Un hôte qui ne contient rien de
  focalisable, un hôte d'édition et un hôte à `tabindex="0"` qui n'est pas un conteneur restent des
  candidats. N'utilisez pas `data-snav-ignore` ici : il écarterait aussi les éléments. Tests :
  « is never the target of a move, and its children are », « is entered as a container when it is
  also declared one » et « keeps an editing host that holds a control, whatever its tabIndex reads »
  (`src/spatial/spatial.browser.test.ts`).
- Désactivé veut dire ce que le navigateur entend par là : un contrôle de formulaire portant
  `disabled`, ou placé dans un `<fieldset disabled>` ailleurs que dans sa première `<legend>`. Un
  lien ou un élément à `tabindex` dans ce fieldset reste un candidat, comme il reste focalisable
  dans le navigateur. Tests : « drops what a disabled fieldset disables, and keeps its first legend
  and its links » (`src/tabbable.browser.test.ts`) et « steps over the controls of a disabled
  fieldset » (`src/spatial/spatial.browser.test.ts`).
- Une exception va plus loin que le navigateur : `disabled` sur un élément qui n'est pas un
  contrôle de formulaire, comme `<div tabindex="0" disabled>` ou `<a href disabled>`, l'écarte
  alors que le navigateur le focalise encore. C'est l'échappatoire d'un élément `aria-disabled`
  ([ADR-0009](../adr/0009-hidden-candidates.md), règle 6). Test : « still rejects disabled on an
  element the browser would focus, ADR-0009 rule 6 » (`src/tabbable.browser.test.ts`).
- Une seconde va plus loin depuis le 2026-09-26 : `inert` sur un ancêtre d'une carte d'image
  écarte ses zones, alors que chromium, firefox et webkit les focalisent tous tant que l'image est
  hors du sous-arbre inerte (Playwright, 2026-09-26). Posez `inert` sur un ancêtre de l'image et de
  la carte à la fois.
- `aria-disabled` reste un candidat, à dessein, parce que l'APG veut que les éléments désactivés
  restent atteignables. Les ancêtres `inert` et les éléments cachés selon `checkVisibility` sont
  écartés. Là où le navigateur n'a pas `checkVisibility`, le repli lit les boîtes de mise en page
  et, depuis le 2026-09-26, la `visibility` calculée, donc `visibility: hidden` est écarté sur les
  deux chemins (règle 5 d'[ADR-0009](../adr/0009-hidden-candidates.md)). Test : « drops
  visibility: hidden on the fallback path, as checkVisibility does » (`src/tabbable.browser.test.ts`).
- Un élément dont **l'une ou l'autre** dimension est à zéro est écarté — le filtre des candidats
  teste `rect.width === 0 || rect.height === 0`, donc un élément de 0 sur 40 n'est pas un
  candidat. C'est le filtre C1 d'[ADR-0009](../adr/0009-hidden-candidates.md) : il inverse un `&&`
  hérité de l'implémentation antérieure ([ADR-0002](../adr/0002-license-and-copyright.md)), qui
  exigeait les deux dimensions à la fois et laissait passer cet élément de 0 sur 40. Un tel
  rectangle ne peint rien, et sa projection sur l'axe transversal est vide, donc la passe
  d'alignement ne peut jamais le déclarer aligné. La règle est zéro, pas petit — un séparateur
  d'un pixel ou un contrôle volontairement fin reste atteignable. Une zone de carte d'image dont la
  forme ne décrit rien — un rectangle de moins de quatre coordonnées, un polygone de moins de six,
  un cercle de moins de trois ou de rayon négatif — mesure un rectangle nul et est écartée de la
  même façon. Test : « drops a shape that describes nothing »
  (`src/spatial/spatial.browser.test.ts`). Un candidat à `opacity: 0` n'est **pas** filtré : cela
  lirait un style calculé par candidat dans la boucle chaude et manquerait de toute façon
  l'opacité héritée d'un ancêtre, donc le filtre C2 est refusé pour la v0 et reporté à la v1.
- Les racines shadow ne sont pas traversées lors de la collecte des candidats : `getFocusables`
  ne voit que le DOM léger en v0, délibérément, et une fixture pour l'autre comportement est
  garée sous forme de test ignoré. Le raisonnement et la destination en v1 sont dans
  [ADR-0008](../adr/0008-shadow-dom.md).

Quand un déplacement vous surprend, lisez la liste évaluée avec `explainMove` de
`@standarx/nav/debug` (`src/debug.ts`). Il ne focalise rien, et ne peut donc pas voir un refus :
quand le navigateur refuse son gagnant, le moteur atterrit sur le candidat suivant. Il lit
l'origine d'une zone de carte d'image par sa forme, comme le moteur. Test : « reads an area's
origin by its shape, as the engine does » (`src/debug.browser.test.ts`).

## Radios et curseurs natifs en mode `app`

En mode `app`, le moteur prend toutes les flèches du clavier, si bien qu'un groupe de radios
natifs et un curseur (`range`) perdent les leurs : ArrowDown déplace le focus vers la radio
suivante sans la cocher, et ArrowRight fait quitter le curseur au focus sans le faire avancer. Le
moteur ne devine jamais quels contrôles laisser tranquilles
([ADR-0026](../adr/0026-native-handler-answer.md)) ; c'est une portée qui le dit, en répondant
`"native"`. Le parcours s'arrête alors avant le moteur et la touche est laissée au navigateur :

```ts
const group = document.querySelector<HTMLElement>("#size")!;

const dispose = input.pushScope(
  (event) =>
    event.source === "keyboard" &&
    (event.intent === "moveUp" || event.intent === "moveDown") &&
    group.contains(document.activeElement)
      ? "native"
      : false,
  { within: group },
);
```

- **Le clavier seulement.** Une manette n'a pas de comportement natif pour une direction : un
  `"native"` pour elle arrêterait le parcours sans rien déplacer. La manette continue de se
  déplacer spatialement, et règle un curseur par le mode engagé (`pushEngageScope`).
- **L'axe propre du contrôle seulement.** Haut et bas pour un groupe de radios vertical, gauche et
  droite pour un curseur. Les flèches d'une télécommande de télévision arrivent dans la page sous
  les mêmes touches `ArrowUp` à `ArrowRight`, donc `event.source` ne la distingue pas d'un clavier ;
  et un groupe de radios natif boucle sur chromium et firefox, si bien qu'une télécommande dont
  toutes les flèches lui reviendraient ne pourrait jamais en sortir. L'autre axe reste au moteur,
  qui laisse toujours une sortie.
- **`within` sur le contrôle**, pour que la réponse atteigne encore la portée quand le contrôle se
  trouve dans une boîte de dialogue piégeante qui nomme sa surface
  ([ADR-0025](../adr/0025-trap-within-its-surface.md)).

Une flèche que le moteur n'a pas pu servir ne fait rien sur une radio native en mode `app` : sans
voisin dans cette direction, le navigateur ferait boucler le groupe et cocherait une radio que
personne n'a choisie, si bien que le moteur annule la touche. Une portée qui ne répond `"native"`
que vers une radio qui existe obtient donc les deux : le navigateur se déplace dans le groupe, et le
moteur le quitte ou s'arrête à ses extrémités. La recette ci-dessus répond pour l'axe entier : le
groupe natif y boucle donc toujours.

Tests, avec de vraies frappes sur chromium, firefox et webkit :
`src/native-answer.browser.test.ts` — ArrowDown coche la radio suivante, ArrowRight quitte le
groupe, ArrowRight et ArrowLeft font avancer et reculer un curseur et ArrowDown le quitte, sans la
portée le moteur se déplace comme avant, et une flèche qui n'a nulle part où aller depuis une radio
ne coche rien.
