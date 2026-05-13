export interface Env {
	APP_ENV: string;
	API_URL: string;
	ANALYTICS_TOKEN: string;
	AUTH_TOKEN: string;
	WEBHOOK_SECRET: string;
	THIRD_PARTY_API_KEY: string;
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		return new Response(
			JSON.stringify(
				{
					environment: env.APP_ENV ?? "not set",
					apiUrl: env.API_URL ?? "not set",
					hasAuthToken: !!env.AUTH_TOKEN,
					hasWebhookSecret: !!env.WEBHOOK_SECRET,
					url: request.url,
					timestamp: new Date().toISOString(),
				},
				null,
				2,
			),
			{ headers: { "Content-Type": "application/json" } },
		);
	},
} satisfies ExportedHandler<Env>;
