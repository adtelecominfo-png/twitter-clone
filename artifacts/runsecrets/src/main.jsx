import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider } from "./hooks/runsecrets";

const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			refetchOnWindowFocus: false,
		},
	},
});

ReactDOM.createRoot(document.getElementById("root")).render(
	<React.StrictMode>
<BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"}>
			<QueryClientProvider client={queryClient}>
<SessionProvider>
				<App />
</SessionProvider>
			</QueryClientProvider>
		</BrowserRouter>
	</React.StrictMode>
);
