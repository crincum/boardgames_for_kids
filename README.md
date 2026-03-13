# boardgames_for_kids

Web app that displays a board game listing table from the BoardGameGeek catalog and supports filtering by:

- age
- weight (complexity)
- playing time
- players

It also displays additional game attributes including type, ratings, designers, publishers, categories, mechanics, and description.

## Run locally

```bash
npm install
npm start
```

Then open:

`http://localhost:3000`

## Notes

- Catalog source: `https://boardgamegeek.com/browse/boardgame`
- The backend fetches catalog pages and detail pages, then enriches rows with extra game attributes.
