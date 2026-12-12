/** The largest JSON body most mutating endpoints accept. */
export const maxBody = 8 * 1024 * 1024;

/**
 * A save carries the old and the new text of a manuscript of up to 4 MiB each. JSON writes quotes
 * and line breaks as two bytes, so this leaves room for both texts at twice their size.
 */
export const maxSourceBody = 16 * 1024 * 1024 + 4096;
