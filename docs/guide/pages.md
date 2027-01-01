# Pages and widgets

A page is a grid of widgets. Every widget shows one thing, and opens a window with more when it is clicked.

![The first page of the demo](../../.github/media/home.webp)

A click on Jellyfin opens this:

![The window of an app](../../.github/media/app.webp)

## Automatic pages

The setup makes pages from what is connected, such as Media, Machines and Storage. An automatic page shows only widgets that have something to show. It becomes a normal page at the first change.

## Edit a page

Choose the edit button next to the search in the bar at the bottom, or right-click an empty place.

| To | Do |
|---|---|
| Add a widget | Click it in the shelf, or drag it to its place |
| Move | Drag it |
| Change it | Select it. The panel has the size, the source, the style, the title and a limit for a warning, as far as the widget has them |
| Remove | Select it and choose **Remove**, or right-click |

There are three sizes: small, medium and large.

On a phone the same widgets stand below each other.

## Widgets are functions

A widget is not made for one product. **Ad blocking** works with every connected service that reports blocked queries. When two services have the same data, choose one under **Source**.

Widgets without a connected plugin are not offered. Turn on a plugin to get more.

## Logos

An app gets the first logo that exists:

1. The one chosen in the settings under **Names**
2. The logo of a known app, from the files of the site or [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons)
3. The picture at a full address in a label, an annotation or a chart: `homepage.icon`, `homarr.icon`, `glance.icon` and `net.unraid.docker.icon` on containers, `gethomepage.dev/icon` in Kubernetes, `icon` of a Helm chart that has the name of the app
4. The icon of its website
5. The first letter of its name

An icon of a website does not count when the page leads to a sign-in page on another host, when it is the default icon of a framework such as Vite or Next.js, or when three or more different apps behind a proxy show the same one. It is looked up again every two weeks, and after a new version or address. After a failure it is tried once a day.

When the website writes the same name better, such as "T3 Code" for the container `t3code`, that spelling is used.

Turn it off with **Website icons** in the settings. [Security](security.md#icons-of-websites) lists what a visit does.

## Pages as text

All pages are in `homelab.yaml`, in the settings under **File**. See [pages](configuration.md#pages).

## Search

**Ctrl K** opens the search, or **Command K** on a Mac. It finds apps, machines and pages, and can start actions such as a restart.
