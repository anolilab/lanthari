/**
 * The front-end libraries the browser capture reads a version of (`capture/page-libraries.ts`), each with the npm package its published
 * vulnerabilities are listed under (`library-advisories.generated.json`). A library belongs here when it keeps its version in a property
 * a page can read and its package has an advisory that concerns a browser. Most of the places come from Library-Detector-for-Chrome (MIT, see
 * `THIRD-PARTY-NOTICES.md`). After a change here, run `node scripts/update-library-advisories.mjs`.
 *
 * This file imports nothing, so the update script can load it with Node alone.
 */

interface PageLibrary {
    /** The attribute that holds the version on some element of the page, for a library without a global. */
    attribute?: string;
    /** Skip the library when this place holds something: another library uses the same global. */
    lacks?: string;
    /** Name shown in the finding. */
    name: string;
    /** Read the library only when one of these places holds something: its global has a common name. */
    needs?: readonly string[];
    npm: string;
    /** Where the version can be, from the window down. The first place with a version counts. */
    paths: readonly string[];
}

const PAGE_LIBRARIES: readonly PageLibrary[] = [
    { name: "jQuery", npm: "jquery", paths: ["jQuery.fn.jquery", "$.fn.jquery"] },
    {
        name: "Bootstrap",
        npm: "bootstrap",
        // Bootstrap 5 has a global; 3 and 4 only register jQuery plugins. jQuery UI has a `tooltip` plugin as well, without a `Constructor`.
        paths: [
            "bootstrap.Tooltip.VERSION",
            "bootstrap.Modal.VERSION",
            "jQuery.fn.tooltip.Constructor.VERSION",
            "jQuery.fn.modal.Constructor.VERSION",
            "jQuery.fn.collapse.Constructor.VERSION",
        ],
    },
    { name: "AngularJS", npm: "angular", paths: ["angular.version.full"] },
    { attribute: "ng-version", name: "Angular", npm: "@angular/core", paths: [] },
    { name: "CKEditor 4", npm: "ckeditor4", paths: ["CKEDITOR.version"] },
    { name: "DataTables", npm: "datatables.net", paths: ["jQuery.fn.dataTable.version"] },
    { name: "DOMPurify", npm: "dompurify", paths: ["DOMPurify.version"] },
    { name: "Fabric.js", npm: "fabric", paths: ["fabric.version"] },
    { name: "Foundation", npm: "foundation-sites", paths: ["Foundation.version"] },
    { name: "GSAP", npm: "gsap", paths: ["gsap.version", "TweenMax.version"] },
    { name: "Handlebars", npm: "handlebars", paths: ["Handlebars.VERSION"] },
    { name: "Handsontable", npm: "handsontable", paths: ["Handsontable.version"] },
    { name: "Highcharts", npm: "highcharts", paths: ["Highcharts.version"] },
    { name: "highlight.js", npm: "highlight.js", paths: ["hljs.versionString"] },
    { name: "jQuery Mobile", npm: "jquery-mobile", paths: ["jQuery.mobile.version"] },
    { name: "jQuery UI", npm: "jquery-ui", paths: ["jQuery.ui.version"] },
    { name: "Knockout", npm: "knockout", paths: ["ko.version"] },
    { name: "Lodash", needs: ["_.runInContext"], npm: "lodash", paths: ["_.VERSION"] },
    { name: "Mapbox.js", npm: "mapbox.js", paths: ["L.mapbox.VERSION"] },
    { name: "Moment Timezone", npm: "moment-timezone", paths: ["moment.tz.version"] },
    { name: "Moment.js", npm: "moment", paths: ["moment.version"] },
    { name: "Mustache", npm: "mustache", paths: ["Mustache.version"] },
    { name: "Next.js", needs: ["__NEXT_DATA__", "__next_f"], npm: "next", paths: ["next.version"] },
    { name: "Plotly.js", npm: "plotly.js", paths: ["Plotly.version"] },
    { name: "RequireJS", npm: "requirejs", paths: ["requirejs.version"] },
    { lacks: "_.runInContext", name: "Underscore", npm: "underscore", paths: ["_.VERSION"] },
    { name: "Video.js", npm: "video.js", paths: ["videojs.VERSION"] },
    { name: "YUI", npm: "yui", paths: ["YUI.version"] },
];

export type { PageLibrary };
export { PAGE_LIBRARIES };
