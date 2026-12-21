# V2-47 — FAQ automatique, première extension interne réelle

## Extension branchée
- **FAQ automatique** (`faq-auto`) est déclarée `installed_default`, gratuite et hors quota Free dans le registre.
- Elle possède un vrai handler interne (`answerFaqAuto`) et la commande `faq-auto question:<texte>` (préfixe ou slash).
- Recherche par mots-clés normalisés (casse et accents ignorés) sur une base FAQ interne : ticket, signalement, partenariat, règlement.
- Sans correspondance, réponse de repli avec suggestions ; question vide gérée proprement.

## Isolation d’erreur
- La commande passe par `EXTENSION_RUNTIME.runExtension`, donc par le garde-fou SDK : timeout, disjoncteur, concurrence, masquage des secrets.
- Une exception fournisseur renvoie `provider_error` avec erreur assainie (`vhp_••••••••`), sans propager ni faire planter le bot.
- Après le seuil d’échecs, l’extension est isolée (`circuit_open`) et masquée de l’aide ; les autres extensions continuent de répondre. La réactivation depuis le panneau remet le disjoncteur à zéro.
- Côté commande, une panne devient un message générique « Extension momentanément indisponible ».

## Tests
- Vitest couvre la recherche FAQ (accents/casse, repli, vide), le handler réel, la commande, le statut `provider_error` assaini, l’isolement `circuit_open`, la reprise et le masquage dans `?aide`.
