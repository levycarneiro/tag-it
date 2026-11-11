/*
 * jQuery UI Tag-it!
 * Copyright 2011, Levy Carneiro Jr. Released under the MIT license; see LICENSE.
 * Original contributors: Levy Carneiro Jr., Martin Rehfeld, Tobias Schmidt,
 * Skylar Challand and Alex Ehlke.
 * Requires jQuery and jQuery UI (widget, autocomplete and their dependencies).
 */
(function($) {
    "use strict";

    function trim(value) {
        return value.replace(/^\s+|\s+$/g, "");
    }

    var tagOptions = [
        "itemName", "fieldName", "name", "availableTags", "tagSource", "initial",
        "startingTags", "removeConfirmation", "caseSensitive", "allowSpaces",
        "animate", "singleField", "singleFieldDelimiter", "singleFieldNode",
        "tabIndex", "autocomplete", "onTagAdded", "onTagRemoved", "onTagClicked", "create"
    ];

    $.widget("ui.tagit", {
        options: {
            itemName: "item",
            fieldName: "tags",
            name: null,
            availableTags: [],
            tagSource: null,
            initial: [],
            startingTags: [],
            removeConfirmation: false,
            caseSensitive: true,
            allowSpaces: false,
            animate: true,
            singleField: false,
            singleFieldDelimiter: ",",
            singleFieldNode: null,
            tabIndex: null,
            autocomplete: {},
            onTagAdded: null,
            onTagRemoved: null,
            onTagClicked: null
        },

        _create: function() {
            var that = this;
            var inputHost = this.element.is("input");
            this._inputHost = inputHost;
            var field = inputHost ? this.element : $(this.options.singleFieldNode);
            this.options.singleField = inputHost || this.options.singleField;
            if (this.options.singleField) {
                if (typeof this.options.singleFieldDelimiter !== "string" || !this.options.singleFieldDelimiter) {
                    $.error("Tag-it requires a nonempty singleFieldDelimiter");
                }
                if (field.length && (field.length !== 1 || !field.is("input") ||
                    $.inArray(field[0].type, ["text", "hidden", "search", "email", "url", "tel"]) === -1)) {
                    $.error("Tag-it singleFieldNode must be one value input");
                }
            }
            this._retired = false;
            this._initialTags = [];
            this._createdList = inputHost;
            this.tagList = inputHost ? $("<ul></ul>").insertAfter(this.element) :
                (this.element.is("ul, ol") ? this.element : this.element.find("ul, ol").first());
            if (!this.tagList.length) {
                this.tagList = $("<ul></ul>").appendTo(this.element);
                this._createdList = true;
            }
            this._originalClass = this.tagList.attr("class");
            this._originalItems = this.tagList.children("li").detach();
            this._tagInput = $("<input type='text' autocomplete='off'>")
                .addClass("tagit-input ui-widget-content");
            if (this.options.tabIndex !== null) {
                this._tagInput.attr("tabindex", this.options.tabIndex);
            }
            this.tagList.addClass("tagit ui-widget ui-widget-content ui-corner-all")
                .append($("<li class='tagit-new'></li>").append(this._tagInput));

            var fieldTags = [];
            if (this.options.singleField) {
                this._createdField = !field.length;
                this._field = field.length ? field : $("<input type='hidden'>").insertAfter(this.tagList);
                this._fieldDisplay = this._field[0].style.display;
                this._fieldDisabled = this._field.prop("disabled");
                fieldTags = String(this._field.val() || "").split(this.options.singleFieldDelimiter);
                if (inputHost) {
                    this._field.hide();
                    this.options.disabled = this.options.disabled || this._fieldDisabled;
                }
                this._updateField();
            }
            this._originalItems.each(function() {
                that.createTag($(this).text(), $(this).attr("class"));
            });
            $.each(fieldTags.concat(this.options.initial || [], this.options.startingTags || []), function(_, value) {
                that.createTag(value);
            });

            this._on(this.tagList, {
                "click .close": function(event) {
                    event.preventDefault();
                    this.removeTag($(event.target).closest(".tagit-choice"));
                    this._tagInput.trigger("focus");
                },
                "keydown .close": function(event) {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        $(event.currentTarget).trigger("click");
                    }
                },
                "click .tagit-label": function(event) {
                    if (this.options.onTagClicked) {
                        event.preventDefault();
                        this._trigger("onTagClicked", event, $(event.target).closest(".tagit-choice"));
                    } else {
                        this._tagInput.trigger("focus");
                    }
                },
                "keydown .tagit-label": function(event) {
                    if (this.options.onTagClicked && (event.key === "Enter" || event.key === " ")) {
                        event.preventDefault();
                        $(event.currentTarget).trigger("click");
                    }
                },
                click: function(event) {
                    if (!$(event.target).closest(".tagit-choice").length) {
                        this._tagInput.trigger("focus");
                    }
                }
            });
            this._on(this._tagInput, {
                keydown: function(event) {
                    if (event.isComposing || (event.originalEvent && event.originalEvent.isComposing) ||
                        event.which === 229) {
                        // Do not let autocomplete consume an IME commit key either.
                        event.stopImmediatePropagation();
                        return;
                    }
                    var code = event.which;
                    var value = this._tagInput.val();
                    var last = this._tags().last();
                    if (code === 8 && value === "") {
                        event.preventDefault();
                        if (!this.options.removeConfirmation || last.hasClass("remove")) {
                            this.removeTag(last);
                        } else {
                            last.addClass("remove ui-state-highlight");
                        }
                        return;
                    }
                    last.removeClass("remove ui-state-highlight");
                    // Let autocomplete consume a selected menu item before committing text.
                    if ((code === 13 || code === 9) && this._tagInput.autocomplete("instance").menu.active) {
                        return;
                    }
                    var openQuote = /^\s*"/.test(value) && !/^\s*".*"\s*$/.test(value);
                    // Modern layouts report the produced character, not a fixed physical key.
                    var comma = event.key ? event.key === "," : code === 188 && !event.shiftKey;
                    if (comma || code === 13 || (code === 9 && value !== "") ||
                        (code === 32 && !this.options.allowSpaces && !openQuote)) {
                        event.preventDefault();
                        this._commitInput();
                        this._tagInput.autocomplete("close");
                    }
                },
                focus: function() { this._menuBlurPending = false; },
                blur: function(event) {
                    if (this._menuPointerDown) {
                        // Autocomplete's own blur handler closes the menu immediately.
                        // Keep the pressed item visible until its native click can select it.
                        this._menuBlurPending = true;
                        event.stopImmediatePropagation();
                        return;
                    }
                    this._menuBlurPending = false;
                    this._scheduleBlur();
                }
            });
            this._refreshAutocomplete();
            if (this._retired) { return; }
            this._on(this._tagInput.autocomplete("widget"), {
                mousedown: function(event) {
                    var item = $(event.target).closest(".ui-menu-item");
                    var menu = this._tagInput.autocomplete("widget");
                    var primary = event.button !== undefined ? event.button === 0 : !event.which || event.which === 1;
                    if (primary && item.parent()[0] === menu[0] &&
                        !item.hasClass("ui-state-disabled")) {
                        this._menuPointerDown = true;
                    }
                }
            });
            this._on(this.document, {mouseup: "_finishMenuPointer", pointercancel: "_finishMenuPointer"});
            this._on(this.window, {blur: "_finishMenuPointer"});
            this._on(this.element.closest("form"), {
                submit: function() { this._commitInput(); }
            });
            this._setOption("disabled", this.options.disabled);
            var initialTags = this._initialTags;
            this._initialTags = null;
            $.each(initialTags, function(_, tag) {
                if (!that._retired) { that._trigger("onTagAdded", null, tag); }
            });
        },

        _tags: function() {
            return this.tagList.children(".tagit-choice:not(.tagit-removing)");
        },

        _fieldName: function() {
            return this.options.name != null ? String(this.options.name) :
                (this.options.singleField ? this.options.fieldName :
                    this.options.itemName + "[" + this.options.fieldName + "][]");
        },

        _updateField: function() {
            if (this._field) {
                if (this._createdField) { this._field.attr("name", this._fieldName()); }
                this._field.val(this.assignedTags().join(this.options.singleFieldDelimiter));
            }
        },

        _cleanedInput: function() {
            return trim(trim(this._tagInput.val()).replace(/,+$/, "")).replace(/^"(.*)"$/, "$1");
        },

        _commitInput: function() {
            if (this._retired || this.options.disabled) { return; }
            var value = this._cleanedInput();
            if (this.options.singleField && value.indexOf(this.options.singleFieldDelimiter) !== -1) { return; }
            this.createTag(value);
            this._tagInput.val("");
        },

        _finishMenuPointer: function(event) {
            if (!this._menuPointerDown) { return; }
            this._menuPointerDown = false;
            var menu = this._tagInput.autocomplete("widget");
            var item = $(event.target).closest(".ui-menu-item");
            var releasedOverItem = event.type === "mouseup" && item.parent()[0] === menu[0] &&
                !item.hasClass("ui-state-disabled");
            clearTimeout(this._menuBlurTimer);
            this._menuBlurTimer = this._delay(function() {
                if (this._retired) { return; }
                var pending = this._menuBlurPending;
                this._menuBlurPending = false;
                if (pending && !this._tagInput.is(":focus")) {
                    // An abandoned press still owes the normal blur/change/commit path.
                    // A selected or vetoed item refocuses the editor before this turn.
                    this._tagInput.autocomplete("close");
                    if (!this._retired) { this._tagInput.triggerHandler("blur"); }
                } else if (!releasedOverItem) {
                    this._tagInput.autocomplete("close");
                }
            });
        },

        _scheduleBlur: function() {
            clearTimeout(this._blurTimer);
            this._blurTimer = this._delay(function() {
                if (!this._menuPointerDown && !this._tagInput.is(":focus")) { this._commitInput(); }
            });
        },

        _refreshAutocomplete: function() {
            var that = this;
            // Clone before translating; never delete properties from the caller's options.
            var settings = $.extend({}, this.options);
            $.each(tagOptions, function(_, key) { delete settings[key]; });
            settings = $.extend(settings, this.options.autocomplete);
            if (settings.source == null) {
                settings.source = this.options.tagSource || function(request, response) {
                    var term = request.term.toLowerCase();
                    response($.grep(that.options.availableTags || [], function(item) {
                        var value = typeof item === "string" ? item : item &&
                            (item.value === undefined ? item.label : item.value);
                        return typeof value === "string" && value.toLowerCase().indexOf(term) !== -1 && that._isNew(value);
                    }));
                };
            }
            var select = settings.select;
            settings.select = function(event, ui) {
                var wasPrevented = event.isDefaultPrevented();
                if (typeof select === "function" && select.call(this, event, ui) === false) { return false; }
                if (that._retired || (!wasPrevented && event.isDefaultPrevented())) { return false; }
                clearTimeout(that._blurTimer);
                var value = String(ui.item.value);
                if (that.options.singleField && value.indexOf(that.options.singleFieldDelimiter) !== -1) { return false; }
                that.createTag(ui.item.value);
                that._tagInput.val("");
                return false;
            };
            settings.disabled = !!this.options.disabled || !!settings.disabled;
            this._tagInput.autocomplete(settings);
        },

        assignedTags: function() {
            var that = this;
            return this._tags().map(function() { return that.tagLabel(this); }).get();
        },

        tagLabel: function(tag) {
            return $(tag).children(".tagit-label").text();
        },

        _isNew: function(value) {
            var caseSensitive = this.options.caseSensitive;
            var formatted = caseSensitive ? value : value.toLowerCase();
            return !this.assignedTags().some(function(tag) {
                return (caseSensitive ? tag : tag.toLowerCase()) === formatted;
            });
        },

        createTag: function(value, additionalClass) {
            if (this._retired || (typeof value !== "string" && typeof value !== "number")) { return false; }
            value = trim(String(value));
            if (!value || !this._isNew(value) || (this.options.singleField &&
                value.indexOf(this.options.singleFieldDelimiter) !== -1)) { return false; }
            var label = $("<span class='tagit-label'></span>").text(value);
            if (this.options.onTagClicked) {
                label.attr({role: "button", tabindex: this.options.disabled ? "-1" : "0"});
            }
            var classes = typeof additionalClass === "string" ? additionalClass.split(/\s+/) : [];
            classes = $.grep(classes, function(name) {
                return $.inArray(name, ["tagit-new", "tagit-removing", "remove"]) === -1;
            });
            var tag = $("<li></li>")
                .addClass("tagit-choice ui-widget-content ui-state-default ui-corner-all")
                .addClass(classes.join(" "))
                .append(label);
            // Attributes and values are assigned through DOM APIs, never HTML concatenation.
            tag.append($("<a class='close' href='#' role='button'></a>")
                .attr({"aria-label": "Remove " + value, tabindex: this.options.disabled ? "-1" : "0"})
                .append($("<span class='text-icon' aria-hidden='true'></span>").text("×"))
                .append($("<span class='ui-icon ui-icon-close' aria-hidden='true'></span>")));
            if (!this.options.singleField) {
                tag.append($("<input type='hidden'>").attr("name", this._fieldName())
                    .val(value).prop("disabled", !!this.options.disabled));
            }
            this._tagInput.parent().before(tag);
            this._updateField();
            this._tagInput.val("");
            if (this._initialTags) { this._initialTags.push(tag); }
            else { this._trigger("onTagAdded", null, tag); }
        },

        removeTag: function(tag, animate) {
            tag = $(tag);
            if (this._retired || tag.length !== 1 || tag.parent()[0] !== this.tagList[0] ||
                !tag.hasClass("tagit-choice") || tag.hasClass("tagit-removing")) { return false; }
            tag.addClass("tagit-removing").find("input").prop("disabled", true);
            this._updateField();
            this._trigger("onTagRemoved", null, tag);
            if (this._retired) { return; }
            if (animate === undefined ? this.options.animate : animate) {
                tag.fadeOut("fast", function() { tag.remove(); });
            } else {
                tag.remove();
            }
        },

        removeAll: function() {
            var that = this;
            this._tags().each(function() { that.removeTag(this, false); });
        },

        _setOption: function(key, value) {
            if (this._tagInput && $.inArray(key, ["singleField", "singleFieldNode", "singleFieldDelimiter"]) !== -1 &&
                value !== this.options[key]) {
                $.error("Tag-it structural field options require destroy and reinitialize");
            }
            this._super(key, value);
            if (!this._tagInput) { return; }
            if (key === "tabIndex") {
                if (value === null) { this._tagInput.removeAttr("tabindex"); }
                else { this._tagInput.attr("tabindex", value); }
            }
            if ($.inArray(key, ["itemName", "fieldName", "name"]) !== -1) {
                this._tags().children("input").attr("name", this._fieldName());
                this._updateField();
            }
            if (key === "onTagClicked") {
                this._tags().children(".tagit-label").removeAttr("role tabindex");
                if (value) { this._tags().children(".tagit-label").attr({role: "button", tabindex: "0"}); }
            }
            if (key === "disabled" && value) {
                this._menuPointerDown = this._menuBlurPending = false;
                clearTimeout(this._menuBlurTimer);
                this._tagInput.autocomplete("close");
                if (this._retired) { return; }
            }
            this._tagInput.prop("disabled", !!this.options.disabled);
            if (this._field) {
                this._field.prop("disabled", !!this.options.disabled || (!this._inputHost && this._fieldDisabled));
            }
            this._tags().children("input").prop("disabled", !!this.options.disabled);
            this._tags().find(".close, .tagit-label[role=button]")
                .attr("tabindex", this.options.disabled ? "-1" : "0");
            this._refreshAutocomplete();
        },

        _destroy: function() {
            this._retired = true;
            this._menuPointerDown = this._menuBlurPending = false;
            clearTimeout(this._blurTimer);
            clearTimeout(this._menuBlurTimer);
            if (!this._tagInput) { return; }
            this._tagInput.autocomplete("destroy");
            this.tagList.children(".tagit-choice, .tagit-new").stop(true, true).remove();
            if (this._createdList) { this.tagList.remove(); }
            else {
                this.tagList.append(this._originalItems);
                if (this._originalClass === undefined) { this.tagList.removeAttr("class"); }
                else { this.tagList.attr("class", this._originalClass); }
            }
            if (this._field) {
                if (this._createdField) { this._field.remove(); }
                else {
                    this._field[0].style.display = this._fieldDisplay;
                    this._field.prop("disabled", this._fieldDisabled);
                }
            }
        }
    });
})(jQuery);
