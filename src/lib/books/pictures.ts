/**
 * The extractor leaves `[[ILLUSTRATION:n]]` where a picture sat. These turn that
 * placeholder into the stored crop, or drop it when no crop could be made.
 */
export function placePictures(html: string, urls: Map<number, string>) {
    const figure = (url: string) =>
        `<figure><img src="${url}" alt=""></figure>`;

    let out = html.replace(
        /<p>\s*\[\[ILLUSTRATION:(\d+)\]\]\s*<\/p>/g,
        (_whole, digits: string) => {
            const url = urls.get(Number.parseInt(digits, 10));
            return url ? figure(url) : "";
        },
    );
    out = out.replace(
        /\[\[ILLUSTRATION:(\d+)\]\]/g,
        (_whole, digits: string) => {
            const url = urls.get(Number.parseInt(digits, 10));
            return url ? `<img src="${url}" alt="">` : "";
        },
    );
    return out.replace(/<p>\s*<\/p>/g, "").trim();
}

export function stripMarkers(html: string) {
    return html
        .replace(/<p>\s*\[\[ILLUSTRATION:\d+\]\]\s*<\/p>/g, "")
        .replace(/\s*\[\[ILLUSTRATION:\d+\]\]\s*/g, " ")
        .replace(/<p>\s*<\/p>/g, "")
        .trim();
}
