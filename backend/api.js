/**This is the API handler for the LiveTranslate extension */
export async function choose_provider(url, options) {
    if (options.provider==="deepseek") {
        return await transcribeDeepseek(url, options);
    }
    return await transcribeOpenRouter(url, options);
}

export async function transcribeDeepseek(url, options) {

}

export async function transcribeOpenRouter(url, options) {}