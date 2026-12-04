export {
  ACCOUNTS_UI,
  clearTabSession,
  fetchBrowserAccounts,
  getTabContextToken,
  getTabUserId,
  redirectToAccountsChooser,
  redirectToChangePassword,
  redirectToSignIn,
  selectBrowserAccount,
  setTabSession,
  validateTabContext,
  type BrowserAccount,
  type SelectedAccountResult,
} from "./session";

export interface User {
  id: string;
  central_user_id?: string | null;
  username: string;
  email: string;
  display_name?: string;
  given_name: string;
  surname: string;
  role: string;
  active: boolean;
}
