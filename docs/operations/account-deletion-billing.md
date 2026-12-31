# Suppression de compte et facturation

Tant que Stripe n’est pas en mode live, la ligne `organization_billing` peut
disparaître avec l’organisation supprimée. Les identifiants client Stripe sont
toutefois copiés dans `stripe_customer_cleanup_tasks` avant cette suppression.
Le worker annule les abonnements encore ouverts. Le client Stripe n’est pas
supprimé, afin de conserver les pièces utiles à un rapprochement ultérieur.

Avant d’activer les paiements réels, il faudra conserver hors du compte
supprimé les justificatifs comptables exigés (identifiants client et
d’abonnement, montants, dates). Cette conservation n’est pas activée dans ce
lot : Stripe reste en test, sans changement de tarif.

Les journaux `account_rights_audit` conservent le type d’événement, un hash de
l’identifiant utilisateur, la date et le résultat. Ils ne stockent ni e-mail
ni contenu de compte.
