import type { SupportedLocale } from "../types";

export interface LegalSectionDictionary {
  title: string;
  paragraphs: readonly string[];
}

export interface LegalPageDictionary {
  title: string;
  description: string;
  sections: readonly LegalSectionDictionary[];
}

export interface LegalStorageEntryDictionary {
  key: string;
  storage: string;
  purpose: string;
  retention: string;
}

export interface LegalDictionary {
  navigation: {
    label: string;
    backToStorefront: string;
    privacy: string;
    terms: string;
    notice: string;
  };
  contact: {
    businessName: string;
    address: string;
    registrationNumber: string;
    email: string;
    phone: string;
    whatsapp: string;
    opensInNewTab: string;
    businessDetails: string;
    rightsTitle: string;
  };
  privacy: LegalPageDictionary & {
    storageTitle: string;
    storageIntro: string;
    storageItems: readonly LegalStorageEntryDictionary[];
    noCookieBanner: string;
  };
  terms: LegalPageDictionary;
  notice: LegalPageDictionary;
}

const en: LegalDictionary = {
  navigation: {
    label: "Legal pages",
    backToStorefront: "Back to the storefront",
    privacy: "Privacy policy",
    terms: "Terms of sale",
    notice: "Legal notice",
  },
  contact: {
    businessName: "Business name",
    address: "Registered or operating address",
    registrationNumber: "Registration number (SIRET / RCS)",
    email: "Email",
    phone: "Phone",
    whatsapp: "WhatsApp",
    opensInNewTab: "Opens in a new tab",
    businessDetails: "Business details",
    rightsTitle: "Exercising your rights",
  },
  privacy: {
    title: "Privacy policy",
    description: "How the storefront uses and protects customer and order data.",
    sections: [
      {
        title: "Who controls your data",
        paragraphs: [
          "{businessName} is responsible for personal data processed through this storefront. Its configured identity, address and contact details are shown on the Legal notice page.",
        ],
      },
      {
        title: "Data we collect",
        paragraphs: [
          "For a guest order, we collect the name and phone number you enter, the products, quantities, price, service mode and scheduling choices in your order, and any kitchen or packing notes. We also collect the delivery address and postcode when delivery is selected.",
          "Technical request information needed to secure the service, prevent abuse and operate the site may also be processed. We do not ask for an account for storefront orders.",
          "We also record cookieless page-view counts (normalized page path with tracking tokens stripped, language, external referrer domain and coarse mobile or desktop device class) without cookies, IP addresses, user agents or personal identifiers, and we honour Do-Not-Track and Global Privacy Control signals.",
        ],
      },
      {
        title: "Why we use the data and our legal bases",
        paragraphs: [
          "We use order and contact data to accept, prepare, deliver and track your order, to answer questions and manage cancellations or refunds, and to establish, exercise or defend legal claims. This processing is necessary to take steps at your request and perform the sale contract, and to pursue our legitimate interest in operating a reliable service.",
          "Order and accounting records are also kept where we have a legal obligation to do so. You may choose locally stored convenience data, such as a remembered name, without creating an account.",
        ],
      },
      {
        title: "Retention",
        paragraphs: [
          "Guest names, phone numbers, delivery addresses and other personal contact details are retained for up to 3 years after the customer's last order. The business owner reviews these records periodically and erases eligible contact details, including when requested, unless a dispute or legal obligation requires a longer period.",
          "Order and accounting records are retained for 10 years under article L123-22 of the French Commercial Code. Cookieless page-view statistics contain no personal data and are purged after 13 months. Browser storage is kept for the periods listed below or until you clear your browser data.",
        ],
      },
      {
        title: "Recipients, processors and hosting regions",
        paragraphs: [
          "Only authorised people operating {businessName} receive the data needed for orders and customer support. The data is not sold or used for advertising profiling.",
          "Supabase processes the PostgreSQL database, authentication and file storage for us in its configured project region. The selected Supabase project is hosted in the European Union. Vercel hosts and serves the application through its configured region and global edge network. Their services may involve restricted international transfers protected by the provider's applicable safeguards.",
          "Address text you type at checkout is sent from our server to the French national address service (IGN Géoplateforme) to suggest addresses and find the nearest collection point. Your IP address is not shared and the text is not stored.",
        ],
      },
      {
        title: "Your rights and how to request erasure",
        paragraphs: [
          "Subject to applicable law, you may request access, correction, restriction, objection, portability or erasure. To make a request, use any configured email, phone or WhatsApp contact shown on the Legal notice page and identify the order involved. We may ask for limited information to verify that the request is yours.",
          "We will erase guest contact details when legally possible. Information in an order or accounting record may need to be kept for the full legal retention period. You may also complain to the competent supervisory authority; in France this is the CNIL.",
        ],
      },
    ],
    storageTitle: "Essential storage and cookies",
    storageIntro:
      "These local values and cookies are used only to remember choices, maintain the cart, save an unfinished checkout, or keep a manager session secure. They are not advertising cookies.",
    storageItems: [
      {
        key: "foodbiz_storefront_cart",
        storage: "Local storage",
        purpose: "Remembers the products and quantities in the cart.",
        retention: "Until checkout is completed, the cart is cleared, or browser data is deleted.",
      },
      {
        key: "foodbiz_storefront_notes",
        storage: "Local storage",
        purpose: "Remembers kitchen or packing notes for the cart.",
        retention: "Until the order is completed, the cart is cleared, or browser data is deleted.",
      },
      {
        key: "foodbiz_storefront_service_mode",
        storage: "Local storage",
        purpose: "Remembers pickup or delivery selection.",
        retention: "Until the selection is cleared or browser data is deleted.",
      },
      {
        key: "foodbiz_storefront_collection_point",
        storage: "Local storage",
        purpose: "Remembers the selected collection point.",
        retention: "Until the selection is cleared or browser data is deleted.",
      },
      {
        key: "foodbiz_storefront_checkout_draft",
        storage: "Local storage",
        purpose: "Keeps unfinished checkout form details on this device.",
        retention: "Until the order is placed, checkout is cleared, or browser data is deleted.",
      },
      {
        key: "foodbiz_guest_contact",
        storage: "Local storage",
        purpose: "Remembers the guest name and phone entered on this device.",
        retention: "Until you clear site data in your browser; no account lookup is performed.",
      },
      {
        key: "foodbiz-theme",
        storage: "Local storage",
        purpose: "Remembers the light, dark or system appearance choice.",
        retention: "Until you change it or clear browser data.",
      },
      {
        key: "foodbiz_locale",
        storage: "Cookie",
        purpose: "Remembers the manager interface language.",
        retention: "Up to 1 year.",
      },
      {
        key: "foodbiz_orders_default_period",
        storage: "HttpOnly Cookie",
        purpose: "Remembers the manager's default orders period on this device.",
        retention: "Up to 1 year.",
      },
      {
        key: "foodbiz:manager-storefront-entry",
        storage: "Session storage",
        purpose:
          "Keeps the return-to-manager shortcut visible after opening the storefront from the installed manager app.",
        retention: "For the current browser tab session only.",
      },
      {
        key: "foodbiz_manager_tip_shown",
        storage: "Session storage",
        purpose: "Ensures at most one manager tip is shown per browser tab session.",
        retention: "For the current browser tab session only.",
      },
      {
        key: "foodbiz_manager_tour_session_dismissed",
        storage: "Session storage",
        purpose: "Remembers that the manager postponed the guided tour for this session.",
        retention: "For the current browser tab session only.",
      },
      {
        key: "foodbiz_storefront_pickup_location",
        storage: "Legacy local storage key",
        purpose: "Older pickup choice migrated and removed by the current app.",
        retention: "Removed when the storefront next reads it.",
      },
      {
        key: "sb-<project-ref>-auth-token[.<chunk>]",
        storage: "Supabase Auth Cookie group",
        purpose:
          "Keeps an authenticated Supabase manager session secure and refreshes it. It is not used for guest ordering.",
        retention: "For the configured Supabase Auth session lifecycle, until sign-out or expiry.",
      },
      {
        key: "foodbiz_mock_session",
        storage: "HttpOnly Cookie (development only)",
        purpose: "Simulates a manager session only when the app is running in mock mode.",
        retention: "Up to 30 days; never enabled in production.",
      },
    ],
    noCookieBanner:
      "We do not show a consent banner because this storefront does not use advertising, cross-site tracking or non-essential cookies. It uses only the essential browser storage listed below.",
  },
  terms: {
    title: "Terms of sale",
    description: "The rules applying to orders placed through the storefront.",
    sections: [
      {
        title: "Seller and scope",
        paragraphs: [
          "These terms apply to orders placed with {businessName} through this storefront. The seller's configured legal name, address, registration number and contact details appear on the Legal notice page.",
        ],
      },
      {
        title: "Products, availability and prices",
        paragraphs: [
          "Products, allergens, prices, availability, delivery fees, minimum order amounts and service modes are shown before confirmation. Prices are expressed in euros and include applicable VAT when indicated. Any delivery or collection-point fee is displayed in the order summary.",
          "The business may cancel and refund or propose an alternative if a product becomes unavailable, a price or stock display is wrong, or the order cannot be fulfilled. We will contact you using the phone supplied with the order.",
        ],
      },
      {
        title: "Placing and accepting an order",
        paragraphs: [
          "Review the cart and your contact, fulfilment, date and payment details before submitting. The order is accepted only when the storefront confirmation is issued and the business has the necessary stock and capacity. Saving an item in the cart is not an order.",
          "You must provide an accurate name and reachable phone number, plus a complete delivery address and postcode when delivery is selected. Preparing an order may depend on the shop's opening hours and chosen service mode.",
        ],
      },
      {
        title: "Payment",
        paragraphs: [
          "Available payment methods and instructions are shown at checkout. A payment is completed only when the stated provider or handover method confirms it. If a payment is not received, the business may cancel the order after attempting to contact you.",
        ],
      },
      {
        title: "Pickup, delivery and timing",
        paragraphs: [
          "A confirmation or estimated preparation time is not a guarantee of delivery at an exact minute. Times may change because of preparation, traffic, weather or other circumstances outside the business's reasonable control. The business will try to contact you if a delay affects your order.",
          "For pickup, bring the order number and collect the order from the configured address or selected collection point. For delivery, you must be reachable and provide safe access to the stated address. Redelivery caused by inaccurate details may not be available or may incur an agreed additional charge.",
        ],
      },
      {
        title: "Food information and allergens",
        paragraphs: [
          "Read the product and allergen information shown on the menu. Shared preparation areas may involve cross-contact. If an allergy or dietary requirement is medically significant, contact the business before ordering and do not rely on the online notes field as a guarantee.",
        ],
      },
      {
        title: "Changes, cancellations, refunds and complaints",
        paragraphs: [
          "Contact the business as soon as possible using the configured email, phone or WhatsApp details if you need to change or cancel an order. Once preparation or delivery has started, changes and cancellation may no longer be possible.",
          "If the order is missing, damaged, incorrect or otherwise non-conforming, contact the business promptly with the order number and relevant details. Your statutory consumer rights, including replacement, price reduction or refund where applicable, are not limited by these terms.",
        ],
      },
      {
        title: "Right of withdrawal",
        paragraphs: [
          "The usual 14-day right of withdrawal may not apply to goods supplied according to your specifications, goods that deteriorate or expire rapidly, and other exclusions provided by applicable consumer law, including article L221-28 of the French Consumer Code. These statutory exclusions do not reduce any other consumer rights that apply.",
        ],
      },
      {
        title: "Personal data, disputes and governing law",
        paragraphs: [
          "Order data is handled as explained in the Privacy policy. Before legal action, please contact the business to seek an amicable solution. These terms are governed by the law of the country where the seller is established, without removing any mandatory consumer protections in your country of residence, and disputes are subject to the competent courts.",
        ],
      },
    ],
  },
  notice: {
    title: "Legal notice",
    description: "Business identity, contact details and site publication information.",
    sections: [
      {
        title: "Publisher and responsible business",
        paragraphs: [
          "This storefront is published by {businessName}. The name, registration number, address and configured contact channels displayed on this page form its public business identity. Missing optional details are not published.",
        ],
      },
      {
        title: "Hosting and infrastructure",
        paragraphs: [
          "The application is hosted and served by Vercel through its configured hosting region and global edge network. Supabase provides the PostgreSQL, authentication and storage infrastructure in the configured European Union project region.",
        ],
      },
      {
        title: "Intellectual property",
        paragraphs: [
          "The business identity, menu content, photography and other original storefront material belong to their respective rights holders. No reproduction, republication or commercial reuse is permitted without prior permission, except as allowed by law.",
        ],
      },
      {
        title: "Privacy and contact",
        paragraphs: [
          "Use the configured contact channels shown on this page for legal notices, privacy-rights requests, complaints or questions about an order. The Privacy policy explains the data processed by the service and applicable retention periods.",
        ],
      },
    ],
  },
};

const fr: LegalDictionary = {
  navigation: {
    label: "Pages légales",
    backToStorefront: "Retour à la boutique",
    privacy: "Politique de confidentialité",
    terms: "Conditions de vente",
    notice: "Mentions légales",
  },
  contact: {
    businessName: "Nom du commerce",
    address: "Adresse d'activité ou du siège",
    registrationNumber: "Numéro d'immatriculation (SIRET / RCS)",
    email: "E-mail",
    phone: "Téléphone",
    whatsapp: "WhatsApp",
    opensInNewTab: "Ouvre dans un nouvel onglet",
    businessDetails: "Informations sur l'entreprise",
    rightsTitle: "Exercer vos droits",
  },
  privacy: {
    title: "Politique de confidentialité",
    description: "Comment la boutique utilise et protège les données clients et de commande.",
    sections: [
      {
        title: "Responsable du traitement",
        paragraphs: [
          "{businessName} est responsable des données personnelles traitées par cette boutique en ligne. Son identité, son adresse et ses coordonnées configurées figurent sur la page Mentions légales.",
        ],
      },
      {
        title: "Données collectées",
        paragraphs: [
          "Pour une commande sans compte, nous recueillons le nom et le numéro de téléphone saisis, ainsi que les produits, quantités, prix, mode de service et horaires de la commande, et les éventuelles instructions pour la cuisine ou l'emballage. L'adresse de livraison et le code postal sont également recueillis lorsqu'une livraison est choisie.",
          "Des informations techniques nécessaires pour sécuriser le service, prévenir les abus et exploiter le site peuvent aussi être traitées. Aucun compte n'est demandé pour commander.",
          "Nous enregistrons également des statistiques de fréquentation sans cookie (chemin de page normalisé sans jeton de suivi, langue, domaine référent externe et catégorie d'appareil mobile ou ordinateur), sans cookie, adresse IP, agent utilisateur ni identifiant personnel, et nous respectons les signaux Do-Not-Track et Global Privacy Control.",
        ],
      },
      {
        title: "Finalités et bases légales",
        paragraphs: [
          "Les données de commande et de contact servent à accepter, préparer, livrer et suivre votre commande, à répondre aux demandes, à gérer les annulations ou remboursements et à établir, exercer ou défendre des droits. Ce traitement est nécessaire aux mesures précontractuelles et à l'exécution du contrat de vente, ainsi qu'à notre intérêt légitime à exploiter un service fiable.",
          "Les données de commande et de comptabilité sont également conservées lorsque la loi l'exige. Les données de confort enregistrées sur votre appareil, comme un nom mémorisé, restent facultatives et ne créent pas de compte.",
        ],
      },
      {
        title: "Durées de conservation",
        paragraphs: [
          "Le nom, le numéro de téléphone, l'adresse de livraison et les autres coordonnées personnelles d'un client invité sont conservés au plus 3 ans après sa dernière commande. Le responsable du commerce examine périodiquement ces données et efface les coordonnées éligibles, y compris sur demande, sauf période plus longue exigée par un litige ou une obligation légale.",
          "Les commandes et pièces comptables sont conservées pendant 10 ans au titre de l'article L123-22 du Code de commerce. Les statistiques de fréquentation sans cookie ne contiennent aucune donnée personnelle et sont purgées après 13 mois. Les informations dans le navigateur sont conservées pendant les durées ci-dessous ou jusqu'à l'effacement de ses données.",
        ],
      },
      {
        title: "Destinataires, sous-traitants et lieux d'hébergement",
        paragraphs: [
          "Seules les personnes autorisées à gérer {businessName} reçoivent les données nécessaires à la préparation des commandes et à l'assistance. Les données ne sont ni vendues ni utilisées pour du profilage publicitaire.",
          "Supabase traite pour notre compte la base PostgreSQL, l'authentification et le stockage de fichiers dans la région configurée du projet. Le projet Supabase retenu est hébergé dans l'Union européenne. Vercel héberge et distribue l'application depuis la région configurée et son réseau mondial en périphérie. Ces services peuvent impliquer des transferts internationaux encadrés par les garanties applicables de chaque prestataire.",
          "Le texte d'adresse que vous saisissez au moment de la commande est envoyé depuis notre serveur au service national d'adresse français (IGN Géoplateforme) afin de suggérer des adresses et de trouver le point relais le plus proche. Votre adresse IP n'est pas transmise et le texte n'est pas conservé.",
        ],
      },
      {
        title: "Vos droits et demandes d'effacement",
        paragraphs: [
          "Sous réserve du droit applicable, vous pouvez demander l'accès, la rectification, la limitation, l'opposition, la portabilité ou l'effacement. Pour exercer ces droits, utilisez l'adresse e-mail, le téléphone ou WhatsApp configuré sur la page Mentions légales et identifiez la commande concernée. Des informations limitées peuvent être demandées pour vérifier votre identité.",
          "Les coordonnées invité seront effacées lorsque la loi le permet. Certaines informations de commande ou de comptabilité peuvent devoir être conservées pendant toute la durée légale. Vous pouvez également saisir l'autorité de contrôle compétente, notamment la CNIL en France.",
        ],
      },
    ],
    storageTitle: "Stockage local et cookies essentiels",
    storageIntro:
      "Ces valeurs locales et cookies servent uniquement à mémoriser des choix, conserver le panier, enregistrer une commande en cours ou maintenir une session gestionnaire sécurisée. Ce ne sont pas des cookies publicitaires.",
    storageItems: [
      {
        key: "foodbiz_storefront_cart",
        storage: "Stockage local",
        purpose: "Mémorise les produits et quantités du panier.",
        retention:
          "Jusqu'à la validation, au vidage du panier ou à l'effacement des données du navigateur.",
      },
      {
        key: "foodbiz_storefront_notes",
        storage: "Stockage local",
        purpose: "Mémorise les instructions de cuisine ou d'emballage du panier.",
        retention:
          "Jusqu'à la commande, au vidage du panier ou à l'effacement des données du navigateur.",
      },
      {
        key: "foodbiz_storefront_service_mode",
        storage: "Stockage local",
        purpose: "Mémorise le choix entre retrait et livraison.",
        retention: "Jusqu'à la modification du choix ou à l'effacement des données du navigateur.",
      },
      {
        key: "foodbiz_storefront_collection_point",
        storage: "Stockage local",
        purpose: "Mémorise le point relais sélectionné.",
        retention: "Jusqu'à la modification du choix ou à l'effacement des données du navigateur.",
      },
      {
        key: "foodbiz_storefront_checkout_draft",
        storage: "Stockage local",
        purpose: "Conserve sur cet appareil les informations d'une commande en cours.",
        retention:
          "Jusqu'à la validation, au vidage de la commande ou à l'effacement des données du navigateur.",
      },
      {
        key: "foodbiz_guest_contact",
        storage: "Stockage local",
        purpose: "Mémorise le nom et le téléphone saisis sur cet appareil.",
        retention:
          "Jusqu'à l'effacement des données du site dans le navigateur\u00A0; aucune recherche de compte n'est effectuée.",
      },
      {
        key: "foodbiz-theme",
        storage: "Stockage local",
        purpose: "Mémorise le choix d'apparence clair, sombre ou système.",
        retention: "Jusqu'à sa modification ou à l'effacement des données du navigateur.",
      },
      {
        key: "foodbiz_locale",
        storage: "Cookie",
        purpose: "Mémorise la langue de l'interface gestionnaire.",
        retention: "Jusqu'à 1 an.",
      },
      {
        key: "foodbiz_orders_default_period",
        storage: "Cookie HttpOnly",
        purpose: "Mémorise la période par défaut de la liste des commandes sur cet appareil.",
        retention: "Jusqu'à 1 an.",
      },
      {
        key: "foodbiz:manager-storefront-entry",
        storage: "Stockage de session",
        purpose:
          "Affiche le retour au gestionnaire après l'ouverture de la boutique depuis l'application gestionnaire installée.",
        retention: "Pendant la session de l'onglet courant uniquement.",
      },
      {
        key: "foodbiz_manager_tip_shown",
        storage: "Stockage de session",
        purpose: "Garantit qu'une seule astuce gestionnaire s'affiche par session d'onglet.",
        retention: "Pendant la session de l'onglet courant uniquement.",
      },
      {
        key: "foodbiz_manager_tour_session_dismissed",
        storage: "Stockage de session",
        purpose: "Mémorise le report de la visite guidée pour la session en cours.",
        retention: "Pendant la session de l'onglet courant uniquement.",
      },
      {
        key: "foodbiz_storefront_pickup_location",
        storage: "Ancienne clé de stockage local",
        purpose: "Ancien choix de retrait migré puis supprimé par l'application actuelle.",
        retention: "Supprimé lors de sa prochaine lecture par la boutique.",
      },
      {
        key: "sb-<project-ref>-auth-token[.<chunk>]",
        storage: "Groupe de Cookies Supabase Auth",
        purpose:
          "Sécurise et renouvelle la session Supabase d'un gestionnaire authentifié\u00A0; il n'est pas utilisé pour commander sans compte.",
        retention:
          "Pendant la session Supabase configurée, jusqu'à la déconnexion ou l'expiration.",
      },
      {
        key: "foodbiz_mock_session",
        storage: "Cookie HttpOnly (développement uniquement)",
        purpose: "Simule une session gestionnaire uniquement en mode de démonstration.",
        retention: "Jusqu'à 30 jours\u00A0; jamais activé en production.",
      },
    ],
    noCookieBanner:
      "Aucune bannière de consentement n'est affichée, car cette boutique n'utilise ni publicité, ni suivi intersites, ni cookie non essentiel. Elle utilise uniquement les stockages essentiels du navigateur listés ci-dessous.",
  },
  terms: {
    title: "Conditions de vente",
    description: "Règles applicables aux commandes passées sur la boutique.",
    sections: [
      {
        title: "Vendeur et champ d'application",
        paragraphs: [
          "Les présentes conditions s'appliquent aux commandes passées auprès de {businessName} sur cette boutique. Le nom, l'adresse, le numéro d'immatriculation et les coordonnées légales du vendeur configurés figurent sur la page Mentions légales.",
        ],
      },
      {
        title: "Produits, disponibilité et prix",
        paragraphs: [
          "Les produits, allergènes, prix, disponibilités, frais de livraison, minimum de commande et modes de service sont indiqués avant validation. Les prix sont exprimés en euros et incluent la TVA applicable lorsqu'elle est indiquée. Les frais de livraison ou de point relais éventuels figurent dans le récapitulatif.",
          "Le commerce peut annuler et rembourser ou proposer un remplacement si un produit devient indisponible, si un prix ou un stock est erroné, ou si la commande ne peut être honorée. Il vous contactera au téléphone saisi avec la commande.",
        ],
      },
      {
        title: "Commande et acceptation",
        paragraphs: [
          "Vérifiez le panier, vos coordonnées, le mode de remise, la date et le paiement avant validation. La commande est acceptée lorsqu'une confirmation est délivrée et que le commerce dispose du stock et de la capacité nécessaires. L'ajout d'un article au panier ne vaut pas commande.",
          "Vous devez fournir un nom exact et un téléphone joignable, ainsi qu'une adresse et un code postal complets en cas de livraison. La préparation dépend des horaires d'ouverture du commerce et du mode de service choisi.",
        ],
      },
      {
        title: "Paiement",
        paragraphs: [
          "Les moyens de paiement disponibles et leurs instructions sont affichés au moment de la commande. Le paiement n'est acquis que lorsqu'il est confirmé selon le prestataire ou le mode de remise indiqué. En l'absence de paiement, le commerce peut annuler la commande après avoir tenté de vous joindre.",
        ],
      },
      {
        title: "Retrait, livraison et horaires",
        paragraphs: [
          "L'heure préparatoire ou de livraison affichée est une estimation, et non une garantie à la minute. Elle peut évoluer en raison de la préparation, de la circulation, de la météo ou d'autres circonstances extérieures raisonnablement contrôlables. Le commerce tentera de vous prévenir si le délai affecte votre commande.",
          "Au retrait, présentez le numéro de commande à l'adresse configurée ou au point relais choisi. En livraison, restez joignable et rendez l'adresse indiquée accessible. Une nouvelle livraison rendue nécessaire par des informations inexactes peut ne pas être possible ou entraîner des frais supplémentaires convenus.",
        ],
      },
      {
        title: "Informations alimentaires et allergènes",
        paragraphs: [
          "Consultez les informations produits et allergènes du menu. Les zones de préparation partagées peuvent entraîner des contacts croisés. En cas d'allergie ou d'exigence alimentaire importante, contactez le commerce avant de commander et ne considérez pas le champ d'instructions comme une garantie.",
        ],
      },
      {
        title: "Modifications, annulations, remboursements et réclamations",
        paragraphs: [
          "Contactez le commerce dès que possible par l'e-mail, le téléphone ou WhatsApp configuré si vous souhaitez modifier ou annuler. Une fois la préparation ou la livraison commencée, la modification ou l'annulation peut ne plus être possible.",
          "En cas de commande absente, endommagée, erronée ou non conforme, contactez rapidement le commerce avec le numéro de commande et les éléments utiles. Vos droits légaux, notamment remplacement, réduction ou remboursement lorsque la loi le prévoit, ne sont pas limités par ces conditions.",
        ],
      },
      {
        title: "Droit de rétractation",
        paragraphs: [
          "Le droit de rétractation habituel de 14 jours peut ne pas s'appliquer aux produits confectionnés selon vos spécifications, aux produits se détériorant ou périssant rapidement et aux autres exclusions prévues par le droit de la consommation, notamment l'article L221-28 du Code de la consommation. Ces exclusions ne retirent aucun autre droit impératif du consommateur.",
        ],
      },
      {
        title: "Données personnelles, litiges et droit applicable",
        paragraphs: [
          "Les données de commande sont traitées selon la Politique de confidentialité. Avant toute action, contactez le commerce afin de rechercher une solution amiable. Ces conditions sont soumises au droit du pays d'établissement du vendeur, sans écarter les protections obligatoires du consommateur dans son pays de résidence, et les litiges relèvent des juridictions compétentes.",
        ],
      },
    ],
  },
  notice: {
    title: "Mentions légales",
    description: "Identité du commerce, coordonnées et informations de publication du site.",
    sections: [
      {
        title: "Éditeur et entreprise responsable",
        paragraphs: [
          "Cette boutique est éditée par {businessName}. Le nom, le numéro d'immatriculation, l'adresse et les coordonnées configurés qui sont affichés sur cette page constituent son identité commerciale publique. Les informations facultatives non renseignées ne sont pas publiées.",
        ],
      },
      {
        title: "Hébergement et infrastructure",
        paragraphs: [
          "L'application est hébergée et distribuée par Vercel depuis sa région d'hébergement configurée et son réseau mondial en périphérie. Supabase fournit l'infrastructure PostgreSQL, l'authentification et le stockage de fichiers dans la région Union européenne configurée du projet.",
        ],
      },
      {
        title: "Propriété intellectuelle",
        paragraphs: [
          "L'identité commerciale, le contenu du menu, les photographies et les autres éléments originaux de la boutique appartiennent à leurs titulaires respectifs. Toute reproduction, republication ou réutilisation commerciale nécessite une autorisation préalable, sauf exception légale.",
        ],
      },
      {
        title: "Confidentialité et contact",
        paragraphs: [
          "Utilisez les coordonnées configurées affichées sur cette page pour toute mention légale, demande relative à la vie privée, réclamation ou question sur une commande. La Politique de confidentialité décrit les données traitées par le service et leurs durées de conservation.",
        ],
      },
    ],
  },
};

export const legalCopy: Record<SupportedLocale, LegalDictionary> = { en, fr };
