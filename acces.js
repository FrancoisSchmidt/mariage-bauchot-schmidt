/* Page de mot de passe.
   Trois mots de passe, trois versions du site :
   - « complet » : les invités de toute la journée ;
   - « soiree »  : les invités de la cérémonie, du vin d'honneur et de la soirée, sans le dîner ;
   - « ceremonie » : les invités de la cérémonie et du vin d'honneur seulement.

   Seules des empreintes (PBKDF2-SHA256, avec sel) sont enregistrées ici, jamais les mots de passe.
   Les majuscules, les accents et les espaces autour du mot de passe sont ignorés.

   Les photos du couple sont chiffrées dans photos.js. Leur clé est elle-même chiffrée avec
   chaque mot de passe, dans CLES_PHOTOS.

   Pour changer un mot de passe : ouvrez le site avec le mot de passe actuel, appuyez sur F12,
   onglet Console, tapez  await nouveauMotDePasse("nouveau mot de passe")  puis collez les deux
   résultats dans EMPREINTES et CLES_PHOTOS, et augmentez le numéro acces.js?v= dans index.html.
   Les invités concernés devront alors saisir le nouveau mot de passe. */

const SEL = '9b9be77b17e986cd898e6cce9ebb8e5b';
const EMPREINTES = {
  complet: '77d9e391feb6b8827c29bdc878985a5ed44660036de8690f265d3f0e0c121e04',
  soiree: '877dfe984d44f36e376f41996957cd56ba93f9148ce5e5a8aeb841d037cad89d',
  ceremonie: '1a9e449e70b12c2ac573ccbd5eae0ada670e3365d21b0400efc0da1fc1a3f9cc',
};
const CLES_PHOTOS = {
  complet: '44cc3788b4fdc38dcdeeff613d6e46f66b4473a2337b9f3036371d526a0be7f0a35aec5937b4c8b3eae0253dab45df7b09e658f4fea80a8d2d94a8f418e16ff5',
  soiree: '574bf0b0232587bc2ee0c4d3d0b7d985415f99bdc33a59421080c37482c896f52558aec6db358e79855183d5c72144c985b44adaf8303e6b684b9477481bbf41',
  ceremonie: '282dfc529cedc144c8425d252afefcfc7f1aebd126fc01150f0868b08c6f2d1c9c4fc572488602a2948cf755a4b55d9cd62edc70074207b9632c815ed5b61eca',
};
const CLE_MEMOIRE = 'mariage-acces';

const enOctets = (hexa) => Uint8Array.from(hexa.match(/../g), (octet) => parseInt(octet, 16));
const enHexa = (octets) => Array.from(new Uint8Array(octets), (o) => o.toString(16).padStart(2, '0')).join('');

// Résultat : l'empreinte (64 caractères), puis la clé secrète qui ouvre les photos (64 caractères)
async function empreinte(motDePasse) {
  const texte = new TextEncoder().encode(
    motDePasse.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
  );
  const cle = await crypto.subtle.importKey('raw', texte, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enOctets(SEL), iterations: 600000 },
    cle,
    512,
  );
  return enHexa(bits);
}

const versionPour = (valeur) =>
  valeur?.length === 128 && Object.keys(EMPREINTES).find((version) => EMPREINTES[version] === valeur.slice(0, 64));

let clePhotos; // connue une fois le site ouvert

const cleAes = (octets) => crypto.subtle.importKey('raw', octets, 'AES-CBC', false, ['encrypt', 'decrypt']);

// Les 16 premiers octets sont le vecteur d'initialisation
async function dechiffrer(cle, donnees) {
  return crypto.subtle.decrypt({ name: 'AES-CBC', iv: donnees.slice(0, 16) }, await cleAes(cle), donnees.slice(16));
}

async function afficherPhotos(version, valeur) {
  try {
    clePhotos = await dechiffrer(enOctets(valeur.slice(64)), enOctets(CLES_PHOTOS[version]));
    for (const image of document.querySelectorAll('[data-photo]')) {
      const donnees = Uint8Array.from(atob(PHOTOS[image.dataset.photo]), (c) => c.charCodeAt(0));
      const photo = await dechiffrer(clePhotos, donnees);
      image.src = URL.createObjectURL(new Blob([photo], { type: 'image/jpeg' }));
    }
  } catch {
    document.getElementById('histoire').hidden = true; // pas de cadres vides
  }
}

// À utiliser dans la console, site ouvert : voir le mode d'emploi en haut du fichier
async function nouveauMotDePasse(motDePasse) {
  const valeur = await empreinte(motDePasse);
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const cle = await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, await cleAes(enOctets(valeur.slice(64))), clePhotos);
  return { EMPREINTES: valeur.slice(0, 64), CLES_PHOTOS: enHexa(iv) + enHexa(cle) };
}

function ouvrirLeSite(version) {
  document.documentElement.dataset.acces = version;
  document.documentElement.classList.remove('verrouille');
  document.dispatchEvent(new Event('acces-ouvert')); // script.js adapte alors les contenus
}

// Ce script est chargé dans l'en-tête : un invité déjà passé ne revoit pas la page d'accès
try {
  const valeur = localStorage.getItem(CLE_MEMOIRE);
  const version = versionPour(valeur);
  if (version) {
    ouvrirLeSite(version);
    document.addEventListener('DOMContentLoaded', () => afficherPhotos(version, valeur));
  }
} catch {
  // Mémoire du navigateur indisponible : le mot de passe sera redemandé
}

document.addEventListener('DOMContentLoaded', () => {
  const formulaire = document.getElementById('acces');
  const champ = document.getElementById('mot-de-passe');
  const message = document.getElementById('acces-message');
  const bouton = formulaire.querySelector('button');

  formulaire.addEventListener('submit', async (evenement) => {
    evenement.preventDefault();
    bouton.disabled = true;
    message.textContent = '';
    try {
      const valeur = await empreinte(champ.value);
      const version = versionPour(valeur);
      if (version) {
        try {
          localStorage.setItem(CLE_MEMOIRE, valeur);
        } catch {
          // Sans mémoire, l'accès vaut pour cette visite seulement
        }
        ouvrirLeSite(version);
        afficherPhotos(version, valeur);
        const cible = location.hash && document.getElementById(location.hash.slice(1));
        if (cible) cible.scrollIntoView();
        else window.scrollTo(0, 0);
      } else {
        message.textContent = "Ce n'est pas le bon mot de passe. Vérifiez-le et réessayez.";
        champ.setAttribute('aria-invalid', 'true');
        champ.select();
      }
    } catch {
      message.textContent = "La vérification n'a pas fonctionné. Ouvrez le site avec une adresse en https, dans un navigateur à jour.";
    } finally {
      bouton.disabled = false;
    }
  });

  // Pied de page : oublier l'accès et revenir au mot de passe
  document.getElementById('changer-acces').addEventListener('click', () => {
    try {
      localStorage.removeItem(CLE_MEMOIRE);
    } catch {
      // Rien à oublier
    }
    location.href = location.pathname;
  });
});
