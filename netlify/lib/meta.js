/*
 * oEmbed YouTube/Vimeo + OG/<title> fallback, 5 s AbortController, escapeHtml
 */

const { escapeHtml } = require('lodash');

// Fetches oEmbed data from YouTube/Vimeo, or falls back to OG/<title> metadata
async function fetchOEmbed(url) {
  const oEmbedUrls = [
    'https://www.youtube.com/oembed',
    'https://vimeo.com/oembed'
  ];

  for (const oEmbedUrl of oEmbedUrls) {
    try {
      const response = await fetch(
        `${oEmbedUrl}?url=${encodeURIComponent(url)}&format=json`,
        { signal: new AbortController().signal, timeout: 5000 }
      );
      if (response.ok) {
        const data = await response.json();
        if (data.title && data.url) {
          return {
            title: data.title,
            description: data.description || '',
            image: data.image || '',
            type: data.type || 'video'
          };
        }
      }
    } catch (error) {
      // Continue to next provider
      if (error.name !== 'AbortError') console.log(`oEmbed fetch failed: ${error.message}`);
    }
  }
  
  return null;
}

// Fallback to OG metadata (from HTML) or <title>
async function fetchOGMetadata(url) {
  try {
    const response = await fetch(url, { signal: new AbortController().signal, timeout: 5000 });
    if (!response.ok) return null;
    
    const html = await response.text();
    
    // Extract metadata using patterns
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const descriptionMatch = html.match(/<meta[^>]+name="description"[^>]*content="([^<]+)"/i);
    const imageMatch = html.match(/<meta[^>]+property="og:image"[^>]+content="([^<]+)"/i);
    
    return {
      title: titleMatch ? escapeHtml(titleMatch[1]) : '',
      description: descriptionMatch ? escapeHtml(descriptionMatch[1]) : '',
      image: imageMatch ? escapeHtml(imageMatch[1]) : ''
    };
  } catch (error) {
    console.log(`OG metadata fetch failed: ${error.message}`);
    return null;
  }
}

// Main function: returns metadata with fallback
async function getMetadata(url) {
  const oEmbedData = await fetchOEmbed(url);
  if (oEmbedData) return oEmbedData;
  
  const ogData = await fetchOGMetadata(url);
  if (ogData) return ogData;
  
  // Final fallback: just the URL title
  return {
    title: url.split('/').pop() || 'Contenido',
    description: '',
    image: ''
  };
}

module.exports = { fetchOEmbed, fetchOGMetadata, getMetadata };