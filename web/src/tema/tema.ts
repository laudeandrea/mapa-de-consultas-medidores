import { createTheme } from '@mui/material/styles';
import type { Theme } from '@mui/material/styles';
import { FUENTES, TEMAS } from './tokens';
import type { NombreTema } from './tokens';

/*
 * El tema de MUI con el diseno aprobado: esquinas casi rectas, bordes finos,
 * sin sombras salvo lo que flota, controles bajos en la PC y de 44 px en el
 * celular, y sin la onda al tocar (responde seco, como un panel de control).
 * Los colores salen de tokens.ts; lo propio de la pagina (tablas, mapa,
 * fichas) usa las mismas variables CSS directamente.
 */
export function crearTema(nombre: NombreTema, celular: boolean): Theme {
  const c = TEMAS[nombre];
  const ctl = celular ? 44 : 28;
  const fs = celular ? 15 : 12.5;
  return createTheme({
    palette: {
      mode: nombre === 'oscuro' ? 'dark' : 'light',
      primary: { main: c.ac, contrastText: c.sobreac },
      success: { main: c.ok },
      warning: { main: c.run },
      error: { main: c.mal },
      info: { main: c.todo },
      background: { default: c.bg, paper: c.s1 },
      text: { primary: c.tx, secondary: c.tx2, disabled: c.ap },
      divider: c.bd,
      action: { hover: c.hov, selected: c.acbg },
    },
    shape: { borderRadius: 3 },
    typography: {
      fontFamily: FUENTES.sans,
      fontSize: celular ? 14 : 13,
      button: { textTransform: 'none', fontWeight: 500 },
    },
    components: {
      MuiButtonBase: { defaultProps: { disableRipple: true } },
      MuiButton: {
        defaultProps: { disableElevation: true, variant: 'outlined', size: 'small' },
        styleOverrides: {
          root: { minHeight: ctl, padding: '0 10px', gap: 6, fontSize: fs, lineHeight: 1.2, borderRadius: 3, whiteSpace: 'nowrap', minWidth: 0 },
          outlined: { borderColor: c.bd2, color: c.tx, backgroundColor: c.s2, '&:hover': { backgroundColor: c.s3, borderColor: c.bd2 } },
          contained: { fontWeight: 600, '&:hover': { backgroundColor: c.ac, filter: 'brightness(1.08)' } },
          text: { color: c.ac },
          startIcon: { marginRight: 0, marginLeft: 0 },
          endIcon: { marginLeft: 0, marginRight: 0 },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: { borderRadius: 3, color: c.tx2, '&:hover': { backgroundColor: c.s3, color: c.tx } },
        },
      },
      MuiInputBase: {
        styleOverrides: {
          root: { fontSize: fs, backgroundColor: c.campo, borderRadius: 3 },
          input: { padding: 0, '&::placeholder': { color: c.ap, opacity: 1 } },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            minHeight: ctl,
            paddingLeft: 8,
            paddingRight: 8,
            '& .MuiOutlinedInput-notchedOutline': { borderColor: c.bd2 },
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: c.ap },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: c.ac, borderWidth: 1 },
          },
          input: { padding: '0' },
        },
      },
      MuiSelect: { styleOverrides: { select: { paddingTop: 0, paddingBottom: 0, display: 'flex', alignItems: 'center', minHeight: 'unset' } } },
      MuiChip: {
        styleOverrides: {
          root: { borderRadius: 2, height: 'var(--chip)', fontSize: celular ? 14 : 12 },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            borderColor: c.bd2,
            color: c.tx2,
            padding: '0 12px',
            fontSize: fs,
            fontWeight: 500,
            minHeight: ctl,
            '&.Mui-selected': { backgroundColor: c.s3, color: c.tx, fontWeight: 600, boxShadow: `inset 0 -2px 0 ${c.ac}` },
            '&.Mui-selected:hover': { backgroundColor: c.s3 },
          },
        },
      },
      MuiTooltip: {
        defaultProps: { enterDelay: 400, disableInteractive: true },
        styleOverrides: {
          tooltip: { backgroundColor: c.s3, color: c.tx, border: `1px solid ${c.bd2}`, fontSize: 12, borderRadius: 3, maxWidth: 420, whiteSpace: 'pre-line' },
        },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: 'none', backgroundColor: c.s1 } } },
      MuiPopover: { styleOverrides: { paper: { border: `1px solid ${c.bd2}`, boxShadow: c.som } } },
      MuiMenu: { styleOverrides: { paper: { border: `1px solid ${c.bd2}`, boxShadow: c.som } } },
      MuiMenuItem: { styleOverrides: { root: { fontSize: fs, minHeight: celular ? 44 : 30 } } },
      MuiDialog: { styleOverrides: { paper: { border: `1px solid ${c.bd2}`, boxShadow: c.som, backgroundColor: c.s1 } } },
      MuiDrawer: { styleOverrides: { paper: { backgroundColor: c.s1, borderColor: c.bd2 } } },
      MuiCheckbox: { defaultProps: { size: 'small' }, styleOverrides: { root: { padding: 4, color: c.ap } } },
      MuiLinearProgress: { styleOverrides: { root: { height: 2, backgroundColor: 'transparent' } } },
      MuiSnackbarContent: { styleOverrides: { root: { backgroundColor: c.s3, color: c.tx, border: `1px solid ${c.bd2}`, borderRadius: 3, fontSize: 13 } } },
    },
  });
}
