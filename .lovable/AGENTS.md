# .lovable

- Usage events (`project.sector_selected`, `sector_cleared`, `card_filter_changed`, `card_sort_changed`; catalog in `.lovable/events.json`) are sent from the existing handlers through `window.parent.__lovableEvents`, inside `try`. Why: the tracker is injected into the host page, not the blob iframe; never send search text.
