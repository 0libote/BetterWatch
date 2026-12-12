import { loadTraktCredentials } from '@common/TraktCredentials';
import { TraktApi } from '@apis/TraktApi';
import { Messaging } from '@common/Messaging';
import { RequestError } from '@common/RequestError';
import { Shared } from '@common/Shared';
import { Utils } from '@common/Utils';
import browser from 'webextension-polyfill';

export type TraktAuthDetails = {
	access_token: string;
	token_type: string;
	expires_in: number;
	refresh_token: string;
	scope: string;
	created_at: number;
};

class _TraktAuth extends TraktApi {
	private refreshPromise: Promise<TraktAuthDetails> | null = null;

	getAuthorizeUrl(state: string): string {
		return `${this.AUTHORIZE_URL}?response_type=code&client_id=${
			Shared.clientId
		}&redirect_uri=${this.getRedirectUrl()}&state=${encodeURIComponent(state)}`;
	}

	getRedirectUrl(): string {
		return browser.identity.getRedirectURL();
	}

	getCode(redirectUrl: string): string {
		const search = redirectUrl.includes('?') ? redirectUrl.split('?')[1] : redirectUrl;
		return new URLSearchParams(search).get('code') ?? '';
	}

	getState(redirectUrl: string): string {
		const search = redirectUrl.includes('?') ? redirectUrl.split('?')[1] : redirectUrl;
		return new URLSearchParams(search).get('state') ?? '';
	}

	createState(): string {
		// Correlate the callback with this exact login attempt using 256 bits of randomness.
		const bytes = crypto.getRandomValues(new Uint8Array(32));
		return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
	}

	hasTokenExpired(auth: TraktAuthDetails): boolean {
		const now = Utils.unix();
		return auth.created_at + auth.expires_in < now;
	}

	async authorize(): Promise<TraktAuthDetails> {
		if (!(await loadTraktCredentials())) {
			throw new Error('Set up your Trakt application in BetterWatch settings first.');
		}
		return this.startIdentityAuth();
	}

	async startIdentityAuth(): Promise<TraktAuthDetails> {
		const state = this.createState();
		let redirectUrl: string;
		try {
			redirectUrl = await browser.identity.launchWebAuthFlow({
				url: this.getAuthorizeUrl(state),
				interactive: true,
			});
		} catch (_err) {
			throw new Error('Trakt sign-in was canceled or could not open. Try again and check the redirect URI in your Trakt application.');
		}
		if (this.getState(redirectUrl) !== state) {
			throw new Error('Trakt OAuth state mismatch.');
		}
		return this.getToken(redirectUrl);
	}

	getToken(redirectUrl: string): Promise<TraktAuthDetails> {
		return this.requestToken({
			code: this.getCode(redirectUrl),
			client_id: Shared.clientId,
			client_secret: Shared.clientSecret,
			redirect_uri: this.getRedirectUrl(),
			grant_type: 'authorization_code',
		});
	}

	refreshToken(refreshToken: string): Promise<TraktAuthDetails> {
		return this.requestToken({
			refresh_token: refreshToken,
			client_id: Shared.clientId,
			client_secret: Shared.clientSecret,
			redirect_uri: this.getRedirectUrl(),
			grant_type: 'refresh_token',
		});
	}

	async requestToken(data: Record<string, unknown>): Promise<TraktAuthDetails> {
		let auth: TraktAuthDetails;
		try {
			await this.activate();
			const responseText = await this.requests.send({
				url: this.REQUEST_TOKEN_URL,
				method: 'POST',
				body: data,
			});
			auth = JSON.parse(responseText) as TraktAuthDetails;
			await Shared.storage.set({ auth }, true);
		} catch (err) {
			// Only drop the stored auth when Trakt rejects the credentials themselves
			// (invalid/expired refresh token). Transient failures — 429 rate limiting,
			// 5xx, network — must keep the refresh_token so the session can recover.
			if (err instanceof RequestError && (err.status === 400 || err.status === 401)) {
				await Shared.storage.remove('auth', true);
			}
			throw err;
		}
		return auth;
	}

	async revokeToken(): Promise<void> {
		await this.activate();
		const values = await Shared.storage.get('auth');
		if (!values.auth?.access_token) return;
		await this.requests.send({
			url: this.REVOKE_TOKEN_URL,
			method: 'POST',
			body: { token: values.auth.access_token, client_id: Shared.clientId },
		});
		await Shared.storage.remove('auth', true);
	}

	async validateToken(): Promise<TraktAuthDetails | null> {
		await loadTraktCredentials();
		if (Shared.pageType !== 'background') {
			return Messaging.toExtension({ action: 'validate-trakt-token' });
		}
		const values = await Shared.storage.get('auth');
		if (!values.auth) {
			return null;
		}
		if (values.auth.refresh_token && this.hasTokenExpired(values.auth)) {
			// Collapse concurrent refreshes (BrowserStorage.init + LoginPage +
			// content scripts) into a single /oauth/token request.
			const refreshPromise = (this.refreshPromise ??= this.refreshToken(
				values.auth.refresh_token
			).finally(() => {
				this.refreshPromise = null;
			}));
			return refreshPromise;
		}
		return values.auth;
	}
}

export const TraktAuth = new _TraktAuth();
