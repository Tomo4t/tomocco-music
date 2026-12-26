// Is this the Android app? (or its layout tried out in a browser, with #phone)
export const isPhone = typeof window !== 'undefined' && (!!window.tm?.phone || location.hash === '#phone');
export const DEVICE = isPhone ? 'phone' : 'computer';
/** Where one of your own files (or its cover) is played from. */
export const localURL = (kind, id) => (isPhone ? `${location.origin}/local/${kind}/${id}` : `tmlocal://${kind}/${id}`);
