# Changelog

All notable changes to `@vantageos/mosaic-i18n` are documented in this file.

## [Unreleased]

### Changed

- The optional peer `i18next` accepts version 26 as well as 25 (`^25.0.0 || ^26.0.0`). / Le peer optionnel `i18next` accepte la version 26 en plus de la 25.

## [0.1.2] — 2026-11-23

### Fixed

- `react-i18next` and `i18next` are now optional peers (`peerDependenciesMeta`). A consumer that only reads the locale JSON files (for example an MCP server) no longer installs react through `react-i18next`. / `react-i18next` et `i18next` deviennent des peers optionnels : un consommateur qui lit seulement les fichiers de locale n'installe plus react.
