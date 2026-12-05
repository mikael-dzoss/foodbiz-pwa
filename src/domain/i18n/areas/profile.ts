import type { SupportedLocale } from "../types";

/** Copy for per-manager profile editing (display name & private profile photo, #369). */
export interface ProfileDictionary {
  sectionTitle: string;
  displayNameLabel: string;
  displayNamePlaceholder: string;
  displayNameHint: string;
  displayNameErrorLength: string;
  displayNameErrorChars: string;
  saveName: string;
  savingName: string;
  nameSaved: string;
  photoLabel: string;
  photoHint: string;
  photoUpload: string;
  photoChange: string;
  photoRemove: string;
  photoUploading: string;
  photoRemoving: string;
  photoSaved: string;
  photoRemoved: string;
  photoError: string;
  cropTitle: string;
  cropInstructions: string;
  cropZoomLabel: string;
  cropSave: string;
  cropCancel: string;
  editProfileLinkLabel: string;
  roleStaff: string;
}

const en: ProfileDictionary = {
  sectionTitle: "Your profile",
  displayNameLabel: "Display name",
  displayNamePlaceholder: "e.g. Marie Dupont",
  displayNameHint: "2 to 50 characters. Shown to you and your team across FoodBiz Manager.",
  displayNameErrorLength: "Display name must be between 2 and 50 characters.",
  displayNameErrorChars: "Display name contains invalid characters.",
  saveName: "Save name",
  savingName: "Saving name…",
  nameSaved: "Display name saved",
  photoLabel: "Profile photo",
  photoHint: "PNG, JPG or WebP, square 1:1, max 1 MB.",
  photoUpload: "Add photo",
  photoChange: "Change photo",
  photoRemove: "Remove photo",
  photoUploading: "Uploading profile photo",
  photoRemoving: "Removing profile photo",
  photoSaved: "Profile photo updated",
  photoRemoved: "Profile photo removed",
  photoError: "This photo could not be used. Try a PNG, JPG or WebP image under 1 MB.",
  cropTitle: "Crop profile photo",
  cropInstructions: "Drag to reposition and use the slider to zoom into a square crop.",
  cropZoomLabel: "Zoom",
  cropSave: "Save photo",
  cropCancel: "Cancel",
  editProfileLinkLabel: "Edit profile for {name}",
  roleStaff: "Staff",
};

const fr: ProfileDictionary = {
  sectionTitle: "Votre profil",
  displayNameLabel: "Nom affiché",
  displayNamePlaceholder: "ex. Marie Dupont",
  displayNameHint: "De 2 à 50 caractères. Affiché pour vous et votre équipe dans FoodBiz Manager.",
  displayNameErrorLength: "Le nom affiché doit contenir entre 2 et 50 caractères.",
  displayNameErrorChars: "Le nom affiché contient des caractères non valides.",
  saveName: "Enregistrer le nom",
  savingName: "Enregistrement…",
  nameSaved: "Nom affiché enregistré",
  photoLabel: "Photo de profil",
  photoHint: "PNG, JPG ou WebP, format carré 1:1, 1 Mo max.",
  photoUpload: "Ajouter une photo",
  photoChange: "Changer la photo",
  photoRemove: "Supprimer la photo",
  photoUploading: "Envoi de la photo de profil",
  photoRemoving: "Suppression de la photo de profil",
  photoSaved: "Photo de profil mise à jour",
  photoRemoved: "Photo de profil supprimée",
  photoError:
    "Impossible d’utiliser cette photo. Essayez un fichier PNG, JPG ou WebP de moins de 1 Mo.",
  cropTitle: "Recadrer la photo de profil",
  cropInstructions: "Glissez pour recentrer et utilisez le curseur pour zoomer au format carré.",
  cropZoomLabel: "Zoom",
  cropSave: "Enregistrer la photo",
  cropCancel: "Annuler",
  editProfileLinkLabel: "Modifier le profil de {name}",
  roleStaff: "Équipe",
};

export const profileCopy: Record<SupportedLocale, ProfileDictionary> = { en, fr };
