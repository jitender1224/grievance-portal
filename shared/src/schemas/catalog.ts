export interface LocalizedName {
  en: string;
  hi: string;
}

/** Category shown on the submission form (DESIGN.md section 6). Department ids stay server-side. */
export interface CategoryDto {
  code: string;
  name: LocalizedName;
}
