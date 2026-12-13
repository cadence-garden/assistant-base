# Maintaining Terraforming


This guide is part of the versioned Plant contract. Changes to required role or
template fields must update the corresponding linked guide entry in the same change.
Keep source links accurate and preserve the distinction between onboarding
requirements and per-task inputs. The template/schema supplies the detailed
field shape; this guide supplies the fast question and verification index.

CI checks source-link integrity and role coverage. For pushes and PRs it also
compares configuration/schema field shapes and explicit requirement markers
against the base revision; relevant changes require a Terraforming update.
This detects structural drift, not every semantic change. The maintainer still
reviews the questions, required conditions and access checks for accuracy.

The short root index and its reachable `terraforming/` sections form one guide.
CI checks their links and role coverage together, including module-only changes.
