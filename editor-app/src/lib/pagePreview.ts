import {
  getCollectionItems,
  type AdaptCollectionKey,
  type AdaptPackageData,
  type JsonObject,
  type JsonValue,
} from './adaptPackage';

interface PreviewComponent {
  blockId: string;
  item: JsonObject;
}

interface PreviewBlock {
  id: string;
  item: JsonObject;
  components: PreviewComponent[];
}

interface PreviewArticle {
  id: string;
  item: JsonObject;
  blocks: PreviewBlock[];
}

export interface PagePreviewData {
  page: JsonObject | null;
  pageId: string | null;
  articles: PreviewArticle[];
}

function asString(value: JsonValue | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function getId(item: JsonObject): string | null {
  return asString(item._id);
}

function getParentId(item: JsonObject): string | null {
  return asString(item._parentId);
}

function indexById(items: JsonObject[]): Map<string, JsonObject> {
  const map = new Map<string, JsonObject>();
  items.forEach((item) => {
    const id = getId(item);
    if (id) {
      map.set(id, item);
    }
  });
  return map;
}

function findPageId(
  collection: AdaptCollectionKey,
  item: JsonObject,
  maps: {
    contentObjectsById: Map<string, JsonObject>;
    articlesById: Map<string, JsonObject>;
    blocksById: Map<string, JsonObject>;
  },
): string | null {
  if (collection === 'contentObjects') {
    return getId(item);
  }

  if (collection === 'articles') {
    return getParentId(item);
  }

  if (collection === 'blocks') {
    const articleId = getParentId(item);
    if (!articleId) {
      return null;
    }
    const article = maps.articlesById.get(articleId);
    return article ? getParentId(article) : null;
  }

  if (collection === 'components') {
    const blockId = getParentId(item);
    if (!blockId) {
      return null;
    }

    const block = maps.blocksById.get(blockId);
    if (!block) {
      return null;
    }

    const articleId = getParentId(block);
    if (!articleId) {
      return null;
    }

    const article = maps.articlesById.get(articleId);
    return article ? getParentId(article) : null;
  }

  return null;
}

export function buildPagePreview(
  pkg: AdaptPackageData | null,
  selected: { collection: AdaptCollectionKey; index: number } | null,
): PagePreviewData {
  if (!pkg) {
    return { page: null, pageId: null, articles: [] };
  }

  const contentObjects = getCollectionItems(pkg, 'contentObjects');
  const articles = getCollectionItems(pkg, 'articles');
  const blocks = getCollectionItems(pkg, 'blocks');
  const components = getCollectionItems(pkg, 'components');

  const contentObjectsById = indexById(contentObjects);
  const articlesById = indexById(articles);
  const blocksById = indexById(blocks);

  if (!selected) {
    return { page: null, pageId: null, articles: [] };
  }

  const sourceItem = getCollectionItems(pkg, selected.collection)[selected.index] ?? null;
  if (!sourceItem) {
    return { page: null, pageId: null, articles: [] };
  }

  const pageId = findPageId(selected.collection, sourceItem, {
    contentObjectsById,
    articlesById,
    blocksById,
  });

  if (!pageId) {
    return { page: null, pageId: null, articles: [] };
  }

  const page = contentObjectsById.get(pageId) ?? null;

  const pageArticles = articles
    .filter((article) => getParentId(article) === pageId)
    .map((article) => {
      const articleId = getId(article) ?? '';
      const articleBlocks = blocks
        .filter((block) => getParentId(block) === articleId)
        .map((block) => {
          const blockId = getId(block) ?? '';
          const blockComponents = components
            .filter((component) => getParentId(component) === blockId)
            .map((component) => ({
              blockId,
              item: component,
            }));

          return {
            id: blockId,
            item: block,
            components: blockComponents,
          };
        });

      return {
        id: articleId,
        item: article,
        blocks: articleBlocks,
      };
    });

  return {
    page,
    pageId,
    articles: pageArticles,
  };
}
