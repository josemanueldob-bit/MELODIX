#!/usr/bin/env python3
"""Generate MeloDix's 4 native Android home-screen widgets (AppWidgetProvider).

Styles:
  1. MeloDix Studio (4x2) - Full glass card with glowing cover, waveform, progress & 5 controls
  2. MeloDix Vinilo (4x2) - Asymmetric glass capsule with vinyl disc, circular progress arc & 3 controls
  3. MeloDix Onda   (4x1) - Organic wavy neon cyan/purple capsule with cover, track & play button
  4. MeloDix Pulso  (4x1) - Sleek glass bar with glowing vertical equalizer, divider, info & progress

Safe to run repeatedly (idempotent). Accepts an optional root path argument
(defaults to "android") so it can be validated locally against a temp directory.
"""

import os
import sys
import textwrap
import xml.etree.ElementTree as ET


def write_file(path: str, content: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(textwrap.dedent(content).lstrip("\n"))


def write_drawables(drawable_dir: str) -> None:
    drawables = {
        "ic_mx_play.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M8,5.14v13.72c0,0.79 0.87,1.27 1.54,0.84l10.8,-6.86c0.62,-0.39 0.62,-1.29 0,-1.68L9.54,4.3C8.87,3.87 8,4.35 8,5.14z" />
            </vector>
        """,
        "ic_mx_pause.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M7,5h3.2c0.55,0 1,0.45 1,1v12c0,0.55 -0.45,1 -1,1H7c-0.55,0 -1,-0.45 -1,-1V6c0,-0.55 0.45,-1 1,-1zM13.8,5H17c0.55,0 1,0.45 1,1v12c0,0.55 -0.45,1 -1,1h-3.2c-0.55,0 -1,-0.45 -1,-1V6c0,-0.55 0.45,-1 1,-1z" />
            </vector>
        """,
        "ic_mx_prev.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M6,6h2.2v12H6V6zM9.6,12l8.9,6V6l-8.9,6z" />
            </vector>
        """,
        "ic_mx_next.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M15.8,6H18v12h-2.2V6zM5.5,18l8.9,-6l-8.9,-6v12z" />
            </vector>
        """,
        "ic_mx_heart_outline.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#00000000"
                    android:strokeColor="#E2E0F5"
                    android:strokeWidth="1.9"
                    android:strokeLineJoin="round"
                    android:strokeLineCap="round"
                    android:pathData="M12,20.2C12,20.2 4,15.3 4,9.2C4,6.4 6.2,4.2 8.9,4.2C10.5,4.2 11.4,5 12,6.1C12.6,5 13.5,4.2 15.1,4.2C17.8,4.2 20,6.4 20,9.2C20,15.3 12,20.2 12,20.2z" />
            </vector>
        """,
        "ic_mx_heart_filled.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#E879F9"
                    android:pathData="M12,20.6C12,20.6 3.7,15.5 3.7,9.2C3.7,6.2 6,4 8.9,4C10.5,4 11.5,4.8 12,6C12.5,4.8 13.5,4 15.1,4C18,4 20.3,6.2 20.3,9.2C20.3,15.5 12,20.6 12,20.6z" />
            </vector>
        """,
        "ic_mx_shuffle.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#00000000"
                    android:strokeColor="#FFFFFF"
                    android:strokeWidth="1.9"
                    android:strokeLineCap="round"
                    android:strokeLineJoin="round"
                    android:pathData="M4,7h3.2c1.6,0 2.7,0.8 4.4,3.1l2.8,3.8C15.9,16.1 17,17 18.8,17H20M4,17h3.2c1.6,0 2.7,-0.8 4.4,-3.1l0.4,-0.5M14.2,9.8l0.2,-0.3C15.9,7.9 17,7 18.8,7H20M17.5,4.6L20,7l-2.5,2.4M17.5,14.6L20,17l-2.5,2.4" />
            </vector>
        """,
        "ic_mx_repeat.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#00000000"
                    android:strokeColor="#FFFFFF"
                    android:strokeWidth="1.9"
                    android:strokeLineCap="round"
                    android:strokeLineJoin="round"
                    android:pathData="M17,4l3,3l-3,3M4,11V9c0,-1.1 0.9,-2 2,-2h14M7,20l-3,-3l3,-3M20,13v2c0,1.1 -0.9,2 -2,2H4" />
            </vector>
        """,
        "ic_mx_repeat_one.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <vector xmlns:android="http://schemas.android.com/apk/res/android"
                android:width="24dp"
                android:height="24dp"
                android:viewportWidth="24"
                android:viewportHeight="24">
                <path
                    android:fillColor="#00000000"
                    android:strokeColor="#FFFFFF"
                    android:strokeWidth="1.9"
                    android:strokeLineCap="round"
                    android:strokeLineJoin="round"
                    android:pathData="M17,4l3,3l-3,3M4,11V9c0,-1.1 0.9,-2 2,-2h14M7,20l-3,-3l3,-3M20,13v2c0,1.1 -0.9,2 -2,2H4" />
                <path
                    android:fillColor="#FFFFFF"
                    android:pathData="M11.6,10.2h1.2v4.6h-1.1v-3.5l-0.9,0.5v-0.9l0.8,-0.7z" />
            </vector>
        """,
        "mx_widget_btn_ring.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <layer-list xmlns:android="http://schemas.android.com/apk/res/android">
                <item>
                    <shape android:shape="oval">
                        <gradient
                            android:angle="45"
                            android:startColor="#99A855F7"
                            android:centerColor="#886366F1"
                            android:endColor="#9938BDF8" />
                        <padding
                            android:top="2dp"
                            android:bottom="2dp"
                            android:left="2dp"
                            android:right="2dp" />
                    </shape>
                </item>
                <item>
                    <shape android:shape="oval">
                        <solid android:color="#CC0E0A21" />
                    </shape>
                </item>
            </layer-list>
        """,
        "mx_widget_btn_ring_violet.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <layer-list xmlns:android="http://schemas.android.com/apk/res/android">
                <item>
                    <shape android:shape="oval">
                        <gradient
                            android:angle="135"
                            android:startColor="#CCC084FC"
                            android:centerColor="#BB7C3AED"
                            android:endColor="#CC38BDF8" />
                        <padding
                            android:top="2.2dp"
                            android:bottom="2.2dp"
                            android:left="2.2dp"
                            android:right="2.2dp" />
                    </shape>
                </item>
                <item>
                    <shape android:shape="oval">
                        <solid android:color="#D6110B28" />
                    </shape>
                </item>
            </layer-list>
        """,
        "mx_widget_btn_gradient.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <layer-list xmlns:android="http://schemas.android.com/apk/res/android">
                <item>
                    <shape android:shape="oval">
                        <gradient
                            android:angle="45"
                            android:startColor="#999333EA"
                            android:endColor="#9938BDF8" />
                        <padding
                            android:top="1.5dp"
                            android:bottom="1.5dp"
                            android:left="1.5dp"
                            android:right="1.5dp" />
                    </shape>
                </item>
                <item>
                    <shape android:shape="oval">
                        <gradient
                            android:angle="315"
                            android:startColor="#9333EA"
                            android:centerColor="#6366F1"
                            android:endColor="#38BDF8" />
                    </shape>
                </item>
            </layer-list>
        """,
        "mx_widget_divider_v.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <shape xmlns:android="http://schemas.android.com/apk/res/android"
                android:shape="rectangle">
                <solid android:color="#40C4B5FD" />
            </shape>
        """,
        # Static fallback backgrounds for instant layout inflation / widget picker preview
        "mx_widget_bg_studio_fallback.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <shape xmlns:android="http://schemas.android.com/apk/res/android"
                android:shape="rectangle">
                <corners android:radius="20dp" />
                <gradient
                    android:angle="315"
                    android:startColor="#EE130C2B"
                    android:centerColor="#EE0A0A1E"
                    android:endColor="#EE07162E" />
                <stroke
                    android:width="1.5dp"
                    android:color="#A855F7" />
            </shape>
        """,
        "mx_widget_bg_wave_fallback.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <shape xmlns:android="http://schemas.android.com/apk/res/android"
                android:shape="rectangle">
                <corners android:radius="42dp" />
                <gradient
                    android:angle="0"
                    android:startColor="#EE150A2E"
                    android:centerColor="#EE0B1026"
                    android:endColor="#EE081B33" />
                <stroke
                    android:width="1.5dp"
                    android:color="#38BDF8" />
            </shape>
        """,
        "mx_widget_bg_pulse_fallback.xml": """
            <?xml version="1.0" encoding="utf-8"?>
            <shape xmlns:android="http://schemas.android.com/apk/res/android"
                android:shape="rectangle">
                <corners android:radius="20dp" />
                <gradient
                    android:angle="315"
                    android:startColor="#EE0B0A1F"
                    android:endColor="#EE120D2A" />
                <stroke
                    android:width="1.2dp"
                    android:color="#818CF8" />
            </shape>
        """,
    }
    for name, body in drawables.items():
        write_file(os.path.join(drawable_dir, name), body)


def write_strings(values_dir: str) -> None:
    write_file(
        os.path.join(values_dir, "strings_widgets.xml"),
        """
        <?xml version="1.0" encoding="utf-8"?>
        <resources>
            <string name="mx_widget_studio_label">MeloDix Studio</string>
            <string name="mx_widget_studio_desc">Portada luminosa, onda de audio, barra de progreso y controles completos.</string>
            <string name="mx_widget_vinyl_label">MeloDix Vinilo</string>
            <string name="mx_widget_vinyl_desc">Disco de vinilo con aro de progreso neón y controles compactos.</string>
            <string name="mx_widget_wave_label">MeloDix Onda</string>
            <string name="mx_widget_wave_desc">Cápsula ondulada neón compacta con portada y reproducir/pausa.</string>
            <string name="mx_widget_pulse_label">MeloDix Pulso</string>
            <string name="mx_widget_pulse_desc">Barra compacta con ecualizador vertical luminoso, favorito y progreso.</string>
        </resources>
        """,
    )


def write_widget_info_xml(xml_dir: str) -> None:
    specs = [
        (
            "melodix_widget_studio_info.xml",
            "widget_melodix_studio",
            "250dp",
            "120dp",
            "4",
            "2",
            "mx_widget_bg_studio_fallback",
            "mx_widget_studio_desc",
        ),
        (
            "melodix_widget_vinyl_info.xml",
            "widget_melodix_vinyl",
            "250dp",
            "120dp",
            "4",
            "2",
            "mx_widget_bg_studio_fallback",
            "mx_widget_vinyl_desc",
        ),
        (
            "melodix_widget_wave_info.xml",
            "widget_melodix_wave",
            "250dp",
            "64dp",
            "4",
            "1",
            "mx_widget_bg_wave_fallback",
            "mx_widget_wave_desc",
        ),
        (
            "melodix_widget_pulse_info.xml",
            "widget_melodix_pulse",
            "250dp",
            "64dp",
            "4",
            "1",
            "mx_widget_bg_pulse_fallback",
            "mx_widget_pulse_desc",
        ),
    ]
    for fname, layout, min_w, min_h, cell_w, cell_h, preview_bg, desc in specs:
        write_file(
            os.path.join(xml_dir, fname),
            f"""
            <?xml version="1.0" encoding="utf-8"?>
            <appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
                android:initialLayout="@layout/{layout}"
                android:previewLayout="@layout/{layout}"
                android:previewImage="@drawable/{preview_bg}"
                android:description="@string/{desc}"
                android:minWidth="{min_w}"
                android:minHeight="{min_h}"
                android:minResizeWidth="220dp"
                android:minResizeHeight="{min_h}"
                android:targetCellWidth="{cell_w}"
                android:targetCellHeight="{cell_h}"
                android:resizeMode="horizontal|vertical"
                android:updatePeriodMillis="0"
                android:widgetCategory="home_screen" />
            """,
        )


def write_layouts(layout_dir: str) -> None:
    # 1. MeloDix Studio (4x2)
    write_file(
        os.path.join(layout_dir, "widget_melodix_studio.xml"),
        """
        <?xml version="1.0" encoding="utf-8"?>
        <FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
            android:id="@+id/mx_studio_root"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:padding="2dp">

            <ImageView
                android:id="@+id/mx_studio_bg"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:scaleType="fitXY"
                android:src="@drawable/mx_widget_bg_studio_fallback"
                android:importantForAccessibility="no" />

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:orientation="vertical"
                android:paddingStart="14dp"
                android:paddingEnd="14dp"
                android:paddingTop="12dp"
                android:paddingBottom="10dp">

                <LinearLayout
                    android:layout_width="match_parent"
                    android:layout_height="0dp"
                    android:layout_weight="1"
                    android:gravity="center_vertical"
                    android:orientation="horizontal">

                    <ImageView
                        android:id="@+id/mx_studio_cover"
                        android:layout_width="76dp"
                        android:layout_height="76dp"
                        android:scaleType="fitCenter"
                        android:contentDescription="Portada" />

                    <LinearLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="1"
                        android:layout_marginStart="12dp"
                        android:gravity="center_vertical"
                        android:orientation="vertical">

                        <LinearLayout
                            android:layout_width="match_parent"
                            android:layout_height="wrap_content"
                            android:gravity="center_vertical"
                            android:orientation="horizontal">

                            <LinearLayout
                                android:id="@+id/mx_studio_info_tap"
                                android:layout_width="0dp"
                                android:layout_height="wrap_content"
                                android:layout_weight="1"
                                android:orientation="vertical">

                                <TextView
                                    android:id="@+id/mx_studio_title"
                                    android:layout_width="match_parent"
                                    android:layout_height="wrap_content"
                                    android:ellipsize="end"
                                    android:maxLines="1"
                                    android:text="MeloDix"
                                    android:textColor="#FFFFFF"
                                    android:textSize="15sp"
                                    android:textStyle="bold" />

                                <TextView
                                    android:id="@+id/mx_studio_artist"
                                    android:layout_width="match_parent"
                                    android:layout_height="wrap_content"
                                    android:layout_marginTop="1dp"
                                    android:ellipsize="end"
                                    android:maxLines="1"
                                    android:text="Toca para reproducir"
                                    android:textColor="#BEB9D8"
                                    android:textSize="12sp" />
                            </LinearLayout>

                            <ImageButton
                                android:id="@+id/mx_studio_btn_fav"
                                android:layout_width="34dp"
                                android:layout_height="34dp"
                                android:background="@android:color/transparent"
                                android:contentDescription="Favorito"
                                android:padding="6dp"
                                android:scaleType="fitCenter"
                                android:src="@drawable/ic_mx_heart_outline" />
                        </LinearLayout>

                        <ImageView
                            android:id="@+id/mx_studio_wave"
                            android:layout_width="match_parent"
                            android:layout_height="30dp"
                            android:layout_marginTop="4dp"
                            android:scaleType="fitCenter"
                            android:importantForAccessibility="no" />
                    </LinearLayout>
                </LinearLayout>

                <ImageView
                    android:id="@+id/mx_studio_progress"
                    android:layout_width="match_parent"
                    android:layout_height="14dp"
                    android:layout_marginTop="4dp"
                    android:scaleType="fitXY"
                    android:importantForAccessibility="no" />

                <LinearLayout
                    android:layout_width="match_parent"
                    android:layout_height="wrap_content"
                    android:orientation="horizontal">

                    <TextView
                        android:id="@+id/mx_studio_time_cur"
                        android:layout_width="0dp"
                        android:layout_height="wrap_content"
                        android:layout_weight="1"
                        android:text="0:00"
                        android:textColor="#C8C4E0"
                        android:textSize="10.5sp" />

                    <TextView
                        android:id="@+id/mx_studio_time_dur"
                        android:layout_width="wrap_content"
                        android:layout_height="wrap_content"
                        android:text="0:00"
                        android:textColor="#C8C4E0"
                        android:textSize="10.5sp" />
                </LinearLayout>

                <LinearLayout
                    android:layout_width="match_parent"
                    android:layout_height="42dp"
                    android:layout_marginTop="2dp"
                    android:gravity="center_vertical"
                    android:orientation="horizontal">

                    <ImageButton
                        android:id="@+id/mx_studio_btn_shuffle"
                        android:layout_width="0dp"
                        android:layout_height="36dp"
                        android:layout_weight="1"
                        android:background="@android:color/transparent"
                        android:contentDescription="Aleatorio"
                        android:padding="8dp"
                        android:scaleType="fitCenter"
                        android:src="@drawable/ic_mx_shuffle" />

                    <ImageButton
                        android:id="@+id/mx_studio_btn_prev"
                        android:layout_width="0dp"
                        android:layout_height="36dp"
                        android:layout_weight="1"
                        android:background="@android:color/transparent"
                        android:contentDescription="Anterior"
                        android:padding="7dp"
                        android:scaleType="fitCenter"
                        android:src="@drawable/ic_mx_prev" />

                    <FrameLayout
                        android:layout_width="0dp"
                        android:layout_height="match_parent"
                        android:layout_weight="1.15"
                        android:gravity="center">

                        <ImageButton
                            android:id="@+id/mx_studio_btn_play"
                            android:layout_width="40dp"
                            android:layout_height="40dp"
                            android:layout_gravity="center"
                            android:background="@drawable/mx_widget_btn_ring"
                            android:contentDescription="Reproducir o pausar"
                            android:padding="10dp"
                            android:scaleType="fitCenter"
                            android:src="@drawable/ic_mx_play" />
                    </FrameLayout>

                    <ImageButton
                        android:id="@+id/mx_studio_btn_next"
                        android:layout_width="0dp"
                        android:layout_height="36dp"
                        android:layout_weight="1"
                        android:background="@android:color/transparent"
                        android:contentDescription="Siguiente"
                        android:padding="7dp"
                        android:scaleType="fitCenter"
                        android:src="@drawable/ic_mx_next" />

                    <ImageButton
                        android:id="@+id/mx_studio_btn_repeat"
                        android:layout_width="0dp"
                        android:layout_height="36dp"
                        android:layout_weight="1"
                        android:background="@android:color/transparent"
                        android:contentDescription="Repetir"
                        android:padding="8dp"
                        android:scaleType="fitCenter"
                        android:src="@drawable/ic_mx_repeat" />
                </LinearLayout>
            </LinearLayout>
        </FrameLayout>
        """,
    )

    # 2. MeloDix Vinilo (4x2)
    write_file(
        os.path.join(layout_dir, "widget_melodix_vinyl.xml"),
        """
        <?xml version="1.0" encoding="utf-8"?>
        <FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
            android:id="@+id/mx_vinyl_root"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:padding="2dp">

            <ImageView
                android:id="@+id/mx_vinyl_bg"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:scaleType="fitXY"
                android:src="@drawable/mx_widget_bg_studio_fallback"
                android:importantForAccessibility="no" />

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:gravity="center_vertical"
                android:orientation="horizontal"
                android:paddingStart="6dp"
                android:paddingEnd="14dp"
                android:paddingTop="6dp"
                android:paddingBottom="6dp">

                <ImageView
                    android:id="@+id/mx_vinyl_disc"
                    android:layout_width="136dp"
                    android:layout_height="136dp"
                    android:scaleType="fitCenter"
                    android:contentDescription="Vinilo" />

                <LinearLayout
                    android:layout_width="0dp"
                    android:layout_height="match_parent"
                    android:layout_weight="1"
                    android:layout_marginStart="6dp"
                    android:gravity="center_vertical"
                    android:orientation="vertical">

                    <LinearLayout
                        android:id="@+id/mx_vinyl_info_tap"
                        android:layout_width="match_parent"
                        android:layout_height="wrap_content"
                        android:orientation="vertical">

                        <TextView
                            android:id="@+id/mx_vinyl_title"
                            android:layout_width="match_parent"
                            android:layout_height="wrap_content"
                            android:ellipsize="end"
                            android:maxLines="1"
                            android:text="MeloDix"
                            android:textColor="#FFFFFF"
                            android:textSize="15.5sp"
                            android:textStyle="bold" />

                        <TextView
                            android:id="@+id/mx_vinyl_artist"
                            android:layout_width="match_parent"
                            android:layout_height="wrap_content"
                            android:layout_marginTop="2dp"
                            android:ellipsize="end"
                            android:maxLines="1"
                            android:text="Toca para reproducir"
                            android:textColor="#C2BCDD"
                            android:textSize="12sp" />
                    </LinearLayout>

                    <LinearLayout
                        android:layout_width="match_parent"
                        android:layout_height="48dp"
                        android:layout_marginTop="8dp"
                        android:gravity="center_vertical"
                        android:orientation="horizontal">

                        <ImageButton
                            android:id="@+id/mx_vinyl_btn_prev"
                            android:layout_width="0dp"
                            android:layout_height="38dp"
                            android:layout_weight="1"
                            android:background="@android:color/transparent"
                            android:contentDescription="Anterior"
                            android:padding="7dp"
                            android:scaleType="fitCenter"
                            android:src="@drawable/ic_mx_prev" />

                        <FrameLayout
                            android:layout_width="0dp"
                            android:layout_height="match_parent"
                            android:layout_weight="1.35">

                            <ImageButton
                                android:id="@+id/mx_vinyl_btn_play"
                                android:layout_width="46dp"
                                android:layout_height="46dp"
                                android:layout_gravity="center"
                                android:background="@drawable/mx_widget_btn_ring_violet"
                                android:contentDescription="Reproducir o pausar"
                                android:padding="12dp"
                                android:scaleType="fitCenter"
                                android:src="@drawable/ic_mx_play" />
                        </FrameLayout>

                        <ImageButton
                            android:id="@+id/mx_vinyl_btn_next"
                            android:layout_width="0dp"
                            android:layout_height="38dp"
                            android:layout_weight="1"
                            android:background="@android:color/transparent"
                            android:contentDescription="Siguiente"
                            android:padding="7dp"
                            android:scaleType="fitCenter"
                            android:src="@drawable/ic_mx_next" />
                    </LinearLayout>

                    <ImageView
                        android:id="@+id/mx_vinyl_wave"
                        android:layout_width="match_parent"
                        android:layout_height="22dp"
                        android:layout_marginTop="6dp"
                        android:scaleType="fitCenter"
                        android:importantForAccessibility="no" />
                </LinearLayout>
            </LinearLayout>
        </FrameLayout>
        """,
    )

    # 3. MeloDix Onda (4x1)
    write_file(
        os.path.join(layout_dir, "widget_melodix_wave.xml"),
        """
        <?xml version="1.0" encoding="utf-8"?>
        <FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
            android:id="@+id/mx_wave_root"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:padding="2dp">

            <ImageView
                android:id="@+id/mx_wave_bg"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:scaleType="fitXY"
                android:src="@drawable/mx_widget_bg_wave_fallback"
                android:importantForAccessibility="no" />

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:gravity="center_vertical"
                android:orientation="horizontal"
                android:paddingStart="18dp"
                android:paddingEnd="22dp"
                android:paddingTop="8dp"
                android:paddingBottom="8dp">

                <ImageView
                    android:id="@+id/mx_wave_cover"
                    android:layout_width="56dp"
                    android:layout_height="56dp"
                    android:scaleType="fitCenter"
                    android:contentDescription="Portada" />

                <LinearLayout
                    android:id="@+id/mx_wave_info_tap"
                    android:layout_width="0dp"
                    android:layout_height="wrap_content"
                    android:layout_weight="1"
                    android:layout_marginStart="12dp"
                    android:layout_marginEnd="10dp"
                    android:orientation="vertical">

                    <TextView
                        android:id="@+id/mx_wave_title"
                        android:layout_width="match_parent"
                        android:layout_height="wrap_content"
                        android:ellipsize="end"
                        android:maxLines="1"
                        android:text="MeloDix"
                        android:textColor="#FFFFFF"
                        android:textSize="14.5sp"
                        android:textStyle="bold" />

                    <TextView
                        android:id="@+id/mx_wave_artist"
                        android:layout_width="match_parent"
                        android:layout_height="wrap_content"
                        android:layout_marginTop="2dp"
                        android:ellipsize="end"
                        android:maxLines="1"
                        android:text="Toca para reproducir"
                        android:textColor="#C8C3E6"
                        android:textSize="11.5sp" />
                </LinearLayout>

                <ImageButton
                    android:id="@+id/mx_wave_btn_play"
                    android:layout_width="46dp"
                    android:layout_height="46dp"
                    android:background="@drawable/mx_widget_btn_gradient"
                    android:contentDescription="Reproducir o pausar"
                    android:padding="12dp"
                    android:scaleType="fitCenter"
                    android:src="@drawable/ic_mx_play" />
            </LinearLayout>
        </FrameLayout>
        """,
    )

    # 4. MeloDix Pulso (4x1)
    write_file(
        os.path.join(layout_dir, "widget_melodix_pulse.xml"),
        """
        <?xml version="1.0" encoding="utf-8"?>
        <FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
            android:id="@+id/mx_pulse_root"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:padding="2dp">

            <ImageView
                android:id="@+id/mx_pulse_bg"
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:scaleType="fitXY"
                android:src="@drawable/mx_widget_bg_pulse_fallback"
                android:importantForAccessibility="no" />

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="match_parent"
                android:gravity="center_vertical"
                android:orientation="horizontal"
                android:paddingStart="14dp"
                android:paddingEnd="14dp"
                android:paddingTop="10dp"
                android:paddingBottom="9dp">

                <ImageView
                    android:id="@+id/mx_pulse_bars"
                    android:layout_width="64dp"
                    android:layout_height="58dp"
                    android:scaleType="fitCenter"
                    android:contentDescription="Reproducir o pausar" />

                <ImageView
                    android:layout_width="1dp"
                    android:layout_height="52dp"
                    android:layout_marginStart="12dp"
                    android:layout_marginEnd="12dp"
                    android:src="@drawable/mx_widget_divider_v"
                    android:importantForAccessibility="no" />

                <LinearLayout
                    android:layout_width="0dp"
                    android:layout_height="wrap_content"
                    android:layout_weight="1"
                    android:orientation="vertical">

                    <LinearLayout
                        android:layout_width="match_parent"
                        android:layout_height="wrap_content"
                        android:gravity="center_vertical"
                        android:orientation="horizontal">

                        <LinearLayout
                            android:id="@+id/mx_pulse_info_tap"
                            android:layout_width="0dp"
                            android:layout_height="wrap_content"
                            android:layout_weight="1"
                            android:orientation="vertical">

                            <TextView
                                android:id="@+id/mx_pulse_title"
                                android:layout_width="match_parent"
                                android:layout_height="wrap_content"
                                android:ellipsize="end"
                                android:maxLines="1"
                                android:text="MeloDix"
                                android:textColor="#FFFFFF"
                                android:textSize="14.5sp"
                                android:textStyle="bold" />

                            <TextView
                                android:id="@+id/mx_pulse_artist"
                                android:layout_width="match_parent"
                                android:layout_height="wrap_content"
                                android:layout_marginTop="1dp"
                                android:ellipsize="end"
                                android:maxLines="1"
                                android:text="Toca para reproducir"
                                android:textColor="#C2BCDD"
                                android:textSize="11.5sp" />
                        </LinearLayout>

                        <ImageButton
                            android:id="@+id/mx_pulse_btn_fav"
                            android:layout_width="32dp"
                            android:layout_height="32dp"
                            android:background="@android:color/transparent"
                            android:contentDescription="Favorito"
                            android:padding="5dp"
                            android:scaleType="fitCenter"
                            android:src="@drawable/ic_mx_heart_outline" />
                    </LinearLayout>

                    <ImageView
                        android:id="@+id/mx_pulse_progress"
                        android:layout_width="match_parent"
                        android:layout_height="13dp"
                        android:layout_marginTop="5dp"
                        android:scaleType="fitXY"
                        android:importantForAccessibility="no" />

                    <LinearLayout
                        android:layout_width="match_parent"
                        android:layout_height="wrap_content"
                        android:orientation="horizontal">

                        <TextView
                            android:id="@+id/mx_pulse_time_cur"
                            android:layout_width="0dp"
                            android:layout_height="wrap_content"
                            android:layout_weight="1"
                            android:text="0:00"
                            android:textColor="#BEB9D8"
                            android:textSize="10sp" />

                        <TextView
                            android:id="@+id/mx_pulse_time_dur"
                            android:layout_width="wrap_content"
                            android:layout_height="wrap_content"
                            android:text="0:00"
                            android:textColor="#BEB9D8"
                            android:textSize="10sp" />
                    </LinearLayout>
                </LinearLayout>
            </LinearLayout>
        </FrameLayout>
        """,
    )


def write_java_classes(java_pkg_dir: str) -> None:
    write_file(
        os.path.join(java_pkg_dir, "MeloDixWidgetState.java"),
        """
        package com.melodix.app;

        import android.content.Context;
        import android.content.SharedPreferences;
        import android.graphics.Bitmap;
        import android.graphics.BitmapFactory;
        import java.io.File;
        import java.io.FileOutputStream;

        public final class MeloDixWidgetState {
            private static final String PREFS_NAME = "melodix_widget_state";
            private static final String ART_FILENAME = "melodix_widget_art.jpg";

            private static Bitmap cachedArt = null;
            private static String cachedArtUrl = "";

            public String trackId = "";
            public String title = "MeloDix";
            public String artist = "Toca para reproducir";
            public String coverUrl = "";
            public long durationSec = 0;
            public long positionSec = 0;
            public boolean isPlaying = false;
            public boolean isFavorite = false;
            public boolean shuffle = false;
            public String repeatMode = "off";

            private static SharedPreferences prefs(Context ctx) {
                return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            }

            public static MeloDixWidgetState load(Context ctx) {
                SharedPreferences sp = prefs(ctx);
                MeloDixWidgetState s = new MeloDixWidgetState();
                s.trackId = sp.getString("trackId", "");
                s.title = sp.getString("title", "MeloDix");
                s.artist = sp.getString("artist", "Toca para reproducir");
                s.coverUrl = sp.getString("coverUrl", "");
                s.durationSec = Math.max(0L, sp.getLong("durationSec", 0L));
                s.positionSec = Math.max(0L, sp.getLong("positionSec", 0L));
                s.isPlaying = sp.getBoolean("isPlaying", false);
                s.isFavorite = sp.getBoolean("isFavorite", false);
                s.shuffle = sp.getBoolean("shuffle", false);
                s.repeatMode = sp.getString("repeatMode", "off");
                return s;
            }

            public void save(Context ctx) {
                prefs(ctx).edit()
                    .putString("trackId", trackId == null ? "" : trackId)
                    .putString("title", (title == null || title.isEmpty()) ? "MeloDix" : title)
                    .putString("artist", (artist == null || artist.isEmpty()) ? "Toca para reproducir" : artist)
                    .putString("coverUrl", coverUrl == null ? "" : coverUrl)
                    .putLong("durationSec", Math.max(0L, durationSec))
                    .putLong("positionSec", Math.max(0L, positionSec))
                    .putBoolean("isPlaying", isPlaying)
                    .putBoolean("isFavorite", isFavorite)
                    .putBoolean("shuffle", shuffle)
                    .putString("repeatMode", repeatMode == null ? "off" : repeatMode)
                    .apply();
            }

            public float progressFraction() {
                if (durationSec <= 0L) return 0f;
                float f = (float) positionSec / (float) durationSec;
                return Math.max(0f, Math.min(1f, f));
            }

            public static String formatTime(long sec) {
                long clamped = Math.max(0L, sec);
                long m = clamped / 60L;
                long s = clamped % 60L;
                return m + ":" + (s < 10 ? "0" + s : String.valueOf(s));
            }

            public static synchronized void saveArtwork(Context ctx, String url, Bitmap bmp) {
                if (bmp == null || ctx == null) return;
                try {
                    int maxDim = 256;
                    int w = bmp.getWidth();
                    int h = bmp.getHeight();
                    Bitmap scaled = bmp;
                    if (w > maxDim || h > maxDim) {
                        float scale = Math.min((float) maxDim / Math.max(1, w), (float) maxDim / Math.max(1, h));
                        int nw = Math.max(1, Math.round(w * scale));
                        int nh = Math.max(1, Math.round(h * scale));
                        scaled = Bitmap.createScaledBitmap(bmp, nw, nh, true);
                    }
                    File out = new File(ctx.getApplicationContext().getCacheDir(), ART_FILENAME);
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        scaled.compress(Bitmap.CompressFormat.JPEG, 86, fos);
                    }
                    cachedArt = scaled;
                    cachedArtUrl = url == null ? "" : url;
                } catch (Exception ignored) {
                }
            }

            public static synchronized void clearArtwork(Context ctx) {
                cachedArt = null;
                cachedArtUrl = "";
                try {
                    File f = new File(ctx.getApplicationContext().getCacheDir(), ART_FILENAME);
                    if (f.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                } catch (Exception ignored) {
                }
            }

            public static synchronized Bitmap loadArtwork(Context ctx, String expectedUrl) {
                if (expectedUrl == null || expectedUrl.isEmpty()) {
                    return null;
                }
                if (cachedArt != null && !cachedArt.isRecycled() && expectedUrl.equals(cachedArtUrl)) {
                    return cachedArt;
                }
                try {
                    File f = new File(ctx.getApplicationContext().getCacheDir(), ART_FILENAME);
                    if (!f.exists()) return null;
                    Bitmap bmp = BitmapFactory.decodeFile(f.getAbsolutePath());
                    if (bmp != null) {
                        cachedArt = bmp;
                        cachedArtUrl = expectedUrl;
                    }
                    return bmp;
                } catch (Exception ignored) {
                    return null;
                }
            }
        }
        """,
    )

    write_file(
        os.path.join(java_pkg_dir, "MeloDixWidgetRenderer.java"),
        """
        package com.melodix.app;

        import android.graphics.Bitmap;
        import android.graphics.BitmapShader;
        import android.graphics.Canvas;
        import android.graphics.Color;
        import android.graphics.LinearGradient;
        import android.graphics.Matrix;
        import android.graphics.Paint;
        import android.graphics.Path;
        import android.graphics.RadialGradient;
        import android.graphics.RectF;
        import android.graphics.Shader;

        /**
         * Pure Android Canvas renderer for the 4 neon glass MeloDix home-screen widgets.
         * Uses compact ARGB_8888 dimensions so RemoteViews Binder payloads remain well below 1 MB.
         */
        public final class MeloDixWidgetRenderer {
            private static final int CYAN = Color.parseColor("#38BDF8");
            private static final int CYAN_BRIGHT = Color.parseColor("#67E8F9");
            private static final int INDIGO = Color.parseColor("#6366F1");
            private static final int VIOLET = Color.parseColor("#9333EA");
            private static final int PURPLE_BRIGHT = Color.parseColor("#C084FC");
            private static final int MAGENTA = Color.parseColor("#D946EF");

            private static Bitmap studioBgCache = null;
            private static Bitmap vinylBgCache = null;
            private static Bitmap waveBgCache = null;
            private static Bitmap pulseBgCache = null;

            private MeloDixWidgetRenderer() {}

            public static Bitmap getStudioBackground() {
                if (studioBgCache != null && !studioBgCache.isRecycled()) return studioBgCache;
                int w = 360, h = 180;
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float pad = 6f;
                float r = 28f;
                RectF rect = new RectF(pad, pad, w - pad, h - pad);

                // Soft outer neon glow
                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                glow.setStyle(Paint.Style.STROKE);
                glow.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xFF9333EA, 0xFF6366F1, 0xFF38BDF8},
                    new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                glow.setStrokeWidth(10f);
                glow.setAlpha(45);
                c.drawRoundRect(rect, r, r, glow);
                glow.setStrokeWidth(5f);
                glow.setAlpha(95);
                c.drawRoundRect(rect, r, r, glow);

                // Dark obsidian glass body
                Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
                fill.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xF0150E2E, 0xF20A0A1E, 0xF008162C},
                    new float[]{0f, 0.52f, 1f}, Shader.TileMode.CLAMP));
                c.drawRoundRect(rect, r, r, fill);

                // Inner aurora mist (violet bottom-left, cyan bottom-right)
                Paint aurora = new Paint(Paint.ANTI_ALIAS_FLAG);
                c.save();
                Path clip = new Path();
                clip.addRoundRect(rect, r, r, Path.Direction.CW);
                c.clipPath(clip);
                aurora.setShader(new RadialGradient(w * 0.14f, h * 0.92f, h * 0.95f,
                    0x55A855F7, 0x00A855F7, Shader.TileMode.CLAMP));
                c.drawRect(rect, aurora);
                aurora.setShader(new RadialGradient(w * 0.92f, h * 0.92f, h * 0.95f,
                    0x6638BDF8, 0x0038BDF8, Shader.TileMode.CLAMP));
                c.drawRect(rect, aurora);
                aurora.setShader(new RadialGradient(w * 0.18f, h * 0.18f, h * 0.85f,
                    0x3038BDF8, 0x0038BDF8, Shader.TileMode.CLAMP));
                c.drawRect(rect, aurora);
                c.restore();

                // Crisp double neon border
                Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
                border.setStyle(Paint.Style.STROKE);
                border.setStrokeWidth(2.4f);
                border.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xFFC084FC, 0xFF818CF8, 0xFF38BDF8, 0xFF67E8F9},
                    new float[]{0f, 0.35f, 0.72f, 1f}, Shader.TileMode.CLAMP));
                c.drawRoundRect(rect, r, r, border);

                studioBgCache = bmp;
                return bmp;
            }

            public static Bitmap getVinylBackground() {
                if (vinylBgCache != null && !vinylBgCache.isRecycled()) return vinylBgCache;
                int w = 360, h = 180;
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);

                // Asymmetric silhouette: rounded full circle left curving smoothly into right card
                Path body = new Path();
                float pad = 6f;
                float rRight = 32f;
                float cy = h * 0.5f;
                float leftCx = 90f;
                float leftR = h * 0.5f - pad;
                body.moveTo(leftCx, pad);
                body.lineTo(w - pad - rRight, pad);
                body.quadTo(w - pad, pad, w - pad, pad + rRight);
                body.lineTo(w - pad, h - pad - rRight);
                body.quadTo(w - pad, h - pad, w - pad - rRight, h - pad);
                body.lineTo(leftCx, h - pad);
                body.arcTo(new RectF(leftCx - leftR, cy - leftR, leftCx + leftR, cy + leftR), 90f, 180f, false);
                body.close();

                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                glow.setStyle(Paint.Style.STROKE);
                glow.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xFFC084FC, 0xFF7C3AED, 0xFF38BDF8},
                    new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
                glow.setStrokeWidth(9f);
                glow.setAlpha(48);
                c.drawPath(body, glow);
                glow.setStrokeWidth(4.5f);
                glow.setAlpha(95);
                c.drawPath(body, glow);

                Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
                fill.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xF2090617, 0xF0110D2B, 0xF0130C30},
                    new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                c.drawPath(body, fill);

                c.save();
                c.clipPath(body);
                Paint mist = new Paint(Paint.ANTI_ALIAS_FLAG);
                mist.setShader(new RadialGradient(w * 0.25f, h * 0.96f, h * 1.1f,
                    0x557C3AED, 0x007C3AED, Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, mist);
                mist.setShader(new RadialGradient(w * 0.92f, h * 0.14f, h * 0.85f,
                    0x3638BDF8, 0x0038BDF8, Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, mist);
                c.restore();

                Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
                border.setStyle(Paint.Style.STROKE);
                border.setStrokeWidth(2.2f);
                border.setShader(new LinearGradient(0, h, w, 0,
                    new int[]{0xFFC084FC, 0xFF7C3AED, 0xFF38BDF8},
                    new float[]{0f, 0.52f, 1f}, Shader.TileMode.CLAMP));
                c.drawPath(body, border);

                vinylBgCache = bmp;
                return bmp;
            }

            public static Bitmap getWaveBackground() {
                if (waveBgCache != null && !waveBgCache.isRecycled()) return waveBgCache;
                int w = 420, h = 126;
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);

                // Signature organic double-lobe wavy capsule matching reference screenshot
                Path wave = new Path();
                wave.moveTo(64f, 9f);
                wave.cubicTo(132f, 2f, 178f, 34f, 232f, 29f);
                wave.cubicTo(294f, 23f, 340f, 4f, 384f, 17f);
                wave.cubicTo(418f, 28f, 419f, 94f, 382f, 108f);
                wave.cubicTo(334f, 125f, 276f, 89f, 210f, 95f);
                wave.cubicTo(150f, 101f, 92f, 124f, 42f, 111f);
                wave.cubicTo(4f, 101f, 2f, 21f, 64f, 9f);
                wave.close();

                // Outer glowing cyan/magenta aura
                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                glow.setStyle(Paint.Style.STROKE);
                glow.setShader(new LinearGradient(0, h, w, 0,
                    new int[]{MAGENTA, VIOLET, CYAN, CYAN_BRIGHT},
                    new float[]{0f, 0.32f, 0.72f, 1f}, Shader.TileMode.CLAMP));
                glow.setStrokeWidth(11f);
                glow.setAlpha(46);
                c.drawPath(wave, glow);
                glow.setStrokeWidth(5.5f);
                glow.setAlpha(95);
                c.drawPath(wave, glow);

                // Dark midnight glass interior
                Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
                fill.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xEC160C30, 0xEC090D24, 0xEC071A33},
                    new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                c.drawPath(wave, fill);

                // Inner flowing aurora ribbons
                c.save();
                c.clipPath(wave);
                Paint aurora = new Paint(Paint.ANTI_ALIAS_FLAG);
                aurora.setShader(new RadialGradient(w * 0.16f, h * 0.12f, h * 1.15f,
                    0x6638BDF8, 0x0038BDF8, Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, aurora);
                aurora.setShader(new RadialGradient(w * 0.85f, h * 0.85f, h * 1.2f,
                    0x6638BDF8, 0x0038BDF8, Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, aurora);
                aurora.setShader(new RadialGradient(w * 0.25f, h * 0.92f, h * 1.0f,
                    0x66C084FC, 0x00C084FC, Shader.TileMode.CLAMP));
                c.drawRect(0, 0, w, h, aurora);

                // Translucent swirling highlight ribbon across center
                Path ribbon = new Path();
                ribbon.moveTo(0f, h * 0.72f);
                ribbon.cubicTo(w * 0.28f, h * 0.16f, w * 0.62f, h * 0.96f, w, h * 0.34f);
                ribbon.lineTo(w, h);
                ribbon.lineTo(0f, h);
                ribbon.close();
                Paint ribPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                ribPaint.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0x35C084FC, 0x2538BDF8, 0x356366F1},
                    new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
                c.drawPath(ribbon, ribPaint);
                c.restore();

                // Crisp neon double-gradient outline
                Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
                border.setStyle(Paint.Style.STROKE);
                border.setStrokeWidth(2.6f);
                border.setShader(new LinearGradient(0, h, w, 0,
                    new int[]{0xFFE879F9, 0xFF818CF8, 0xFF38BDF8, 0xFF67E8F9},
                    new float[]{0f, 0.36f, 0.7f, 1f}, Shader.TileMode.CLAMP));
                c.drawPath(wave, border);

                waveBgCache = bmp;
                return bmp;
            }

            public static Bitmap getPulseBackground() {
                if (pulseBgCache != null && !pulseBgCache.isRecycled()) return pulseBgCache;
                int w = 420, h = 126;
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float pad = 5f;
                float r = 28f;
                RectF rect = new RectF(pad, pad, w - pad, h - pad);

                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                glow.setStyle(Paint.Style.STROKE);
                glow.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{CYAN, INDIGO, PURPLE_BRIGHT},
                    new float[]{0f, 0.52f, 1f}, Shader.TileMode.CLAMP));
                glow.setStrokeWidth(8f);
                glow.setAlpha(38);
                c.drawRoundRect(rect, r, r, glow);
                glow.setStrokeWidth(4f);
                glow.setAlpha(85);
                c.drawRoundRect(rect, r, r, glow);

                Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
                fill.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xF00B0B21, 0xF20D0A22, 0xF0150E2F},
                    new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
                c.drawRoundRect(rect, r, r, fill);

                c.save();
                Path clip = new Path();
                clip.addRoundRect(rect, r, r, Path.Direction.CW);
                c.clipPath(clip);
                Paint mist = new Paint(Paint.ANTI_ALIAS_FLAG);
                mist.setShader(new RadialGradient(w * 0.14f, h * 0.52f, h * 0.9f,
                    0x3838BDF8, 0x0038BDF8, Shader.TileMode.CLAMP));
                c.drawRect(rect, mist);
                mist.setShader(new RadialGradient(w * 0.92f, h * 0.88f, h * 0.95f,
                    0x44A855F7, 0x00A855F7, Shader.TileMode.CLAMP));
                c.drawRect(rect, mist);
                c.restore();

                Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
                border.setStyle(Paint.Style.STROKE);
                border.setStrokeWidth(2.0f);
                border.setShader(new LinearGradient(0, 0, w, h,
                    new int[]{0xFF67E8F9, 0xFF818CF8, 0xFFC084FC},
                    new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                c.drawRoundRect(rect, r, r, border);

                pulseBgCache = bmp;
                return bmp;
            }

            public static Bitmap renderRoundedCover(Bitmap art, int size, boolean withNeonRing) {
                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float pad = Math.max(3f, size * 0.03f);
                float r = size * 0.15f;
                RectF rect = new RectF(pad, pad, size - pad, size - pad);

                // Base dark fill
                Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
                bg.setShader(new LinearGradient(0, 0, size, size,
                    0xFF1A103C, 0xFF0A1D3D, Shader.TileMode.CLAMP));
                c.drawRoundRect(rect, r, r, bg);

                if (art != null && !art.isRecycled()) {
                    BitmapShader shader = new BitmapShader(art, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
                    Matrix m = new Matrix();
                    float innerW = rect.width();
                    float innerH = rect.height();
                    float scale = Math.max(innerW / Math.max(1, art.getWidth()), innerH / Math.max(1, art.getHeight()));
                    float dx = rect.left + (innerW - art.getWidth() * scale) * 0.5f;
                    float dy = rect.top + (innerH - art.getHeight() * scale) * 0.5f;
                    m.setScale(scale, scale);
                    m.postTranslate(dx, dy);
                    shader.setLocalMatrix(m);
                    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                    p.setShader(shader);
                    c.drawRoundRect(rect, r, r, p);
                } else {
                    drawPlaceholderEmblem(c, rect, size);
                }

                if (withNeonRing) {
                    Paint rim = new Paint(Paint.ANTI_ALIAS_FLAG);
                    rim.setStyle(Paint.Style.STROKE);
                    rim.setStrokeWidth(Math.max(2f, size * 0.018f));
                    rim.setShader(new LinearGradient(0, 0, size, size,
                        new int[]{CYAN_BRIGHT, INDIGO, MAGENTA},
                        new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                    c.drawRoundRect(rect, r, r, rim);
                }
                return bmp;
            }

            private static void drawPlaceholderEmblem(Canvas c, RectF rect, int size) {
                float cx = rect.centerX();
                float cy = rect.centerY();
                float ringR = rect.width() * 0.34f;
                Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
                ring.setStyle(Paint.Style.STROKE);
                ring.setStrokeWidth(Math.max(2.5f, size * 0.045f));
                ring.setShader(new LinearGradient(cx - ringR, cy - ringR, cx + ringR, cy + ringR,
                    CYAN_BRIGHT, MAGENTA, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, ringR, ring);

                Path mPath = new Path();
                float mw = ringR * 0.62f;
                float mh = ringR * 0.58f;
                mPath.moveTo(cx - mw, cy + mh * 0.72f);
                mPath.lineTo(cx - mw, cy - mh * 0.7f);
                mPath.lineTo(cx, cy + mh * 0.16f);
                mPath.lineTo(cx + mw, cy - mh * 0.7f);
                mPath.lineTo(cx + mw, cy + mh * 0.72f);
                Paint mPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                mPaint.setStyle(Paint.Style.STROKE);
                mPaint.setStrokeCap(Paint.Cap.ROUND);
                mPaint.setStrokeJoin(Paint.Join.ROUND);
                mPaint.setStrokeWidth(Math.max(2.8f, size * 0.055f));
                mPaint.setColor(Color.WHITE);
                c.drawPath(mPath, mPaint);
            }

            public static Bitmap renderVinylDisc(Bitmap art, int size, float progress, long positionSec, boolean isPlaying) {
                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float cx = size * 0.5f;
                float cy = size * 0.5f;
                float outerR = size * 0.44f;

                // Subtle purple halo beneath disc
                Paint halo = new Paint(Paint.ANTI_ALIAS_FLAG);
                halo.setShader(new RadialGradient(cx, cy, size * 0.5f,
                    0x557C3AED, 0x00000000, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, size * 0.5f, halo);

                // Dark glossy vinyl body
                Paint vinyl = new Paint(Paint.ANTI_ALIAS_FLAG);
                vinyl.setShader(new RadialGradient(cx, cy, outerR,
                    new int[]{0xFF0A0814, 0xFF171329, 0xFF0A0814, 0xFF1A1530, 0xFF07060F},
                    new float[]{0.35f, 0.56f, 0.72f, 0.87f, 1f}, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, outerR, vinyl);

                // Fine concentric grooves
                Paint groove = new Paint(Paint.ANTI_ALIAS_FLAG);
                groove.setStyle(Paint.Style.STROKE);
                groove.setStrokeWidth(1.0f);
                for (float f = 0.52f; f <= 0.94f; f += 0.06f) {
                    groove.setColor(0x28A78BFA);
                    c.drawCircle(cx, cy, outerR * f, groove);
                }

                // Glossy diagonal light reflection rotating subtly with playback position
                float sheenAngle = isPlaying ? (positionSec * 12f) % 360f : 28f;
                c.save();
                c.rotate(sheenAngle, cx, cy);
                Paint sheen = new Paint(Paint.ANTI_ALIAS_FLAG);
                sheen.setStyle(Paint.Style.STROKE);
                sheen.setStrokeWidth(outerR * 0.34f);
                sheen.setColor(0x16C4B5FD);
                RectF sr = new RectF(cx - outerR * 0.72f, cy - outerR * 0.72f, cx + outerR * 0.72f, cy + outerR * 0.72f);
                c.drawArc(sr, -28f, 44f, false, sheen);
                c.drawArc(sr, 152f, 44f, false, sheen);
                c.restore();

                // Center circular album art label
                float artR = outerR * 0.48f;
                if (art != null && !art.isRecycled()) {
                    BitmapShader shader = new BitmapShader(art, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
                    Matrix m = new Matrix();
                    float d = artR * 2f;
                    float scale = Math.max(d / Math.max(1, art.getWidth()), d / Math.max(1, art.getHeight()));
                    float dx = cx - art.getWidth() * scale * 0.5f;
                    float dy = cy - art.getHeight() * scale * 0.5f;
                    m.setScale(scale, scale);
                    m.postTranslate(dx, dy);
                    shader.setLocalMatrix(m);
                    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
                    p.setShader(shader);
                    c.drawCircle(cx, cy, artR, p);
                } else {
                    RectF ar = new RectF(cx - artR, cy - artR, cx + artR, cy + artR);
                    Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
                    bg.setShader(new LinearGradient(ar.left, ar.top, ar.right, ar.bottom,
                        0xFF2E1065, 0xFF0C4A6E, Shader.TileMode.CLAMP));
                    c.drawCircle(cx, cy, artR, bg);
                    drawPlaceholderEmblem(c, ar, Math.round(artR * 2f));
                }

                // Glowing rim around circular cover
                Paint artRim = new Paint(Paint.ANTI_ALIAS_FLAG);
                artRim.setStyle(Paint.Style.STROKE);
                artRim.setStrokeWidth(2.6f);
                artRim.setShader(new LinearGradient(cx - artR, cy - artR, cx + artR, cy + artR,
                    CYAN_BRIGHT, MAGENTA, Shader.TileMode.CLAMP));
                c.drawCircle(cx, cy, artR, artRim);

                // Outer progress track
                float arcR = outerR * 0.94f;
                RectF arcRect = new RectF(cx - arcR, cy - arcR, cx + arcR, cy + arcR);
                Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
                track.setStyle(Paint.Style.STROKE);
                track.setStrokeWidth(3.2f);
                track.setColor(0x30C4B5FD);
                c.drawCircle(cx, cy, arcR, track);

                // Glowing progress arc & luminous thumb dot
                float sweep = Math.max(12f, Math.min(360f, progress * 360f));
                float startAngle = -88f;
                Paint arcGlow = new Paint(Paint.ANTI_ALIAS_FLAG);
                arcGlow.setStyle(Paint.Style.STROKE);
                arcGlow.setStrokeCap(Paint.Cap.ROUND);
                arcGlow.setStrokeWidth(9f);
                arcGlow.setColor(0x48C084FC);
                c.drawArc(arcRect, startAngle, sweep, false, arcGlow);

                Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                arcPaint.setStyle(Paint.Style.STROKE);
                arcPaint.setStrokeCap(Paint.Cap.ROUND);
                arcPaint.setStrokeWidth(4.0f);
                arcPaint.setShader(new LinearGradient(cx, cy - arcR, cx + arcR, cy + arcR,
                    new int[]{PURPLE_BRIGHT, VIOLET, CYAN},
                    new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));
                c.drawArc(arcRect, startAngle, sweep, false, arcPaint);

                double rad = Math.toRadians(startAngle + sweep);
                float tx = cx + (float) Math.cos(rad) * arcR;
                float ty = cy + (float) Math.sin(rad) * arcR;
                Paint dotHalo = new Paint(Paint.ANTI_ALIAS_FLAG);
                dotHalo.setColor(0x66E879F9);
                c.drawCircle(tx, ty, 7.5f, dotHalo);
                Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
                dot.setColor(Color.parseColor("#F5D0FE"));
                c.drawCircle(tx, ty, 4.2f, dot);

                return bmp;
            }

            public static Bitmap renderWaveform(int w, int h, int bars, float progress, boolean isPlaying, int seed, boolean verticalPalette) {
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float gap = w / (float) (bars * 1.95f + 0.5f);
                float barW = gap * 0.96f;
                float totalW = bars * barW + (bars - 1) * gap;
                float startX = (w - totalW) * 0.5f;
                float cy = h * 0.5f;
                float maxHalf = h * 0.44f;

                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                Paint bar = new Paint(Paint.ANTI_ALIAS_FLAG);

                for (int i = 0; i < bars; i++) {
                    float t = bars <= 1 ? 0.5f : i / (float) (bars - 1);
                    float envelope = (float) Math.sin(t * Math.PI);
                    float wave = 0.52f + 0.48f * (float) Math.sin(i * 0.93f + seed * 0.72f);
                    float wave2 = 0.65f + 0.35f * (float) Math.cos(i * 1.71f - seed * 0.44f);
                    float amp = (0.18f + 0.82f * envelope * wave * wave2) * (isPlaying ? 1.0f : 0.48f);
                    float hh = Math.max(barW * 0.7f, maxHalf * amp);
                    float x = startX + i * (barW + gap);
                    RectF rf = new RectF(x, cy - hh, x + barW, cy + hh);
                    float rad = barW * 0.5f;

                    int topColor, bottomColor;
                    if (verticalPalette) {
                        // Studio / Pulso: electric cyan outer shoulders -> neon violet center
                        float mix = 1f - Math.abs(t - 0.5f) * 2f;
                        topColor = blendColor(CYAN_BRIGHT, PURPLE_BRIGHT, mix);
                        bottomColor = blendColor(CYAN, VIOLET, mix * 0.85f + 0.15f);
                    } else {
                        topColor = t <= progress ? CYAN_BRIGHT : 0xCC9F7AEA;
                        bottomColor = t <= progress ? VIOLET : 0xAA38BDF8;
                    }

                    // Soft bloom halo behind bar
                    RectF grf = new RectF(rf.left - 1.6f, rf.top - 1.8f, rf.right + 1.6f, rf.bottom + 1.8f);
                    glow.setShader(new LinearGradient(x, rf.top, x, rf.bottom, topColor, bottomColor, Shader.TileMode.CLAMP));
                    glow.setAlpha(isPlaying ? 70 : 38);
                    c.drawRoundRect(grf, rad + 1.5f, rad + 1.5f, glow);

                    bar.setShader(new LinearGradient(x, rf.top, x, rf.bottom, topColor, bottomColor, Shader.TileMode.CLAMP));
                    bar.setAlpha(245);
                    c.drawRoundRect(rf, rad, rad, bar);
                }
                return bmp;
            }

            public static Bitmap renderPulseEqualizer(int size, boolean isPlaying, int seed) {
                Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                int bars = 7;
                float gap = size * 0.056f;
                float barW = (size * 0.84f - gap * (bars - 1)) / bars;
                float startX = (size - (bars * barW + (bars - 1) * gap)) * 0.5f;
                float cy = size * 0.5f;
                float[] baseHeights = new float[]{0.30f, 0.54f, 0.78f, 0.66f, 0.90f, 0.60f, 0.36f};

                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                Paint bar = new Paint(Paint.ANTI_ALIAS_FLAG);

                for (int i = 0; i < bars; i++) {
                    float t = i / (float) (bars - 1);
                    float mod = isPlaying ? (0.76f + 0.24f * (float) Math.sin(seed * 1.1f + i * 1.35f)) : 0.58f;
                    float hh = Math.max(barW * 0.8f, size * 0.44f * baseHeights[i] * mod);
                    float x = startX + i * (barW + gap);
                    RectF rf = new RectF(x, cy - hh, x + barW, cy + hh);
                    float rad = barW * 0.5f;

                    int topColor = blendColor(CYAN_BRIGHT, INDIGO, t);
                    int botColor = blendColor(INDIGO, PURPLE_BRIGHT, t * 0.9f + 0.1f);

                    RectF grf = new RectF(rf.left - 3f, rf.top - 3f, rf.right + 3f, rf.bottom + 3f);
                    glow.setShader(new LinearGradient(x, rf.top, x, rf.bottom, topColor, botColor, Shader.TileMode.CLAMP));
                    glow.setAlpha(isPlaying ? 75 : 42);
                    c.drawRoundRect(grf, rad + 2f, rad + 2f, glow);

                    bar.setShader(new LinearGradient(x, rf.top, x, rf.bottom, topColor, botColor, Shader.TileMode.CLAMP));
                    bar.setAlpha(255);
                    c.drawRoundRect(rf, rad, rad, bar);
                }
                return bmp;
            }

            public static Bitmap renderProgressBar(int w, int h, float progress) {
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(bmp);
                float cy = h * 0.5f;
                float padX = 8f;
                float trackH = 4.2f;
                float usableW = Math.max(1f, w - padX * 2f);
                float p = Math.max(0f, Math.min(1f, progress));
                float thumbX = padX + usableW * p;

                Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
                track.setColor(0x45D8D4F2);
                c.drawRoundRect(new RectF(padX, cy - trackH * 0.5f, w - padX, cy + trackH * 0.5f),
                    trackH * 0.5f, trackH * 0.5f, track);

                if (thumbX > padX + 2f) {
                    Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                    glow.setShader(new LinearGradient(padX, cy, thumbX, cy,
                        new int[]{PURPLE_BRIGHT, VIOLET, CYAN},
                        new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                    glow.setAlpha(90);
                    c.drawRoundRect(new RectF(padX, cy - trackH * 1.1f, thumbX, cy + trackH * 1.1f),
                        trackH, trackH, glow);

                    Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
                    fill.setShader(new LinearGradient(padX, cy, thumbX, cy,
                        new int[]{0xFFE879F9, 0xFF818CF8, 0xFF38BDF8},
                        new float[]{0f, 0.5f, 1f}, Shader.TileMode.CLAMP));
                    c.drawRoundRect(new RectF(padX, cy - trackH * 0.5f, thumbX, cy + trackH * 0.5f),
                        trackH * 0.5f, trackH * 0.5f, fill);
                }

                // Glowing white thumb dot
                Paint halo = new Paint(Paint.ANTI_ALIAS_FLAG);
                halo.setColor(0x55C084FC);
                c.drawCircle(thumbX, cy, 8.2f, halo);
                Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
                dot.setColor(Color.WHITE);
                c.drawCircle(thumbX, cy, 4.9f, dot);

                return bmp;
            }

            private static int blendColor(int c1, int c2, float ratio) {
                float t = Math.max(0f, Math.min(1f, ratio));
                int a = Math.round(Color.alpha(c1) + (Color.alpha(c2) - Color.alpha(c1)) * t);
                int r = Math.round(Color.red(c1) + (Color.red(c2) - Color.red(c1)) * t);
                int g = Math.round(Color.green(c1) + (Color.green(c2) - Color.green(c1)) * t);
                int b = Math.round(Color.blue(c1) + (Color.blue(c2) - Color.blue(c1)) * t);
                return Color.argb(a, r, g, b);
            }
        }
        """,
    )

    write_file(
        os.path.join(java_pkg_dir, "MeloDixWidgetUpdater.java"),
        """
        package com.melodix.app;

        import android.app.PendingIntent;
        import android.appwidget.AppWidgetManager;
        import android.content.ComponentName;
        import android.content.Context;
        import android.content.Intent;
        import android.graphics.Bitmap;
        import android.graphics.BitmapFactory;
        import android.os.Handler;
        import android.os.Looper;
        import android.widget.RemoteViews;
        import java.io.InputStream;
        import java.net.HttpURLConnection;
        import java.net.URL;
        import java.util.concurrent.ExecutorService;
        import java.util.concurrent.Executors;
        import org.json.JSONObject;

        public final class MeloDixWidgetUpdater {
            public static final String ACTION_WIDGET_CMD = "com.melodix.app.WIDGET_CMD";
            private static final ExecutorService artPool = Executors.newSingleThreadExecutor();
            private static final Handler mainHandler = new Handler(Looper.getMainLooper());
            private static volatile String fetchingUrl = "";

            private MeloDixWidgetUpdater() {}

            public static void applyJsonPayload(Context ctx, String jsonStr) {
                if (ctx == null || jsonStr == null || jsonStr.isEmpty()) return;
                try {
                    JSONObject obj = new JSONObject(jsonStr);
                    MeloDixWidgetState prev = MeloDixWidgetState.load(ctx);
                    String prevCover = prev.coverUrl;

                    prev.trackId = obj.optString("id", prev.trackId);
                    prev.title = obj.optString("title", "MeloDix");
                    prev.artist = obj.optString("artist", "Toca para reproducir");
                    String nextCover = obj.optString("coverUrl", "");
                    prev.coverUrl = nextCover;
                    prev.durationSec = Math.max(0L, obj.optLong("durationSec", prev.durationSec));
                    prev.positionSec = Math.max(0L, obj.optLong("positionSec", prev.positionSec));
                    prev.isPlaying = obj.optBoolean("isPlaying", prev.isPlaying);
                    prev.isFavorite = obj.optBoolean("isFavorite", prev.isFavorite);
                    if (obj.has("shuffle")) {
                        prev.shuffle = obj.optBoolean("shuffle", prev.shuffle);
                    }
                    prev.repeatMode = obj.optString("repeatMode", prev.repeatMode);
                    prev.save(ctx);

                    if (!nextCover.equals(prevCover)) {
                        if (nextCover.isEmpty()) {
                            MeloDixWidgetState.clearArtwork(ctx);
                        } else if (nextCover.startsWith("http")) {
                            fetchCoverAsync(ctx.getApplicationContext(), nextCover);
                        }
                    } else if (!nextCover.isEmpty() && nextCover.startsWith("http")
                        && MeloDixWidgetState.loadArtwork(ctx, nextCover) == null) {
                        fetchCoverAsync(ctx.getApplicationContext(), nextCover);
                    }

                    updateAll(ctx);
                } catch (Exception ignored) {
                }
            }

            public static void syncFromService(
                Context ctx,
                String title,
                String artist,
                String coverUrl,
                long durationMs,
                long positionMs,
                boolean isPlaying,
                boolean isFavorite,
                boolean shuffle,
                String repeatMode,
                Bitmap artwork
            ) {
                if (ctx == null) return;
                MeloDixWidgetState s = MeloDixWidgetState.load(ctx);
                s.title = (title == null || title.isEmpty()) ? "MeloDix" : title;
                s.artist = (artist == null || artist.isEmpty()) ? "Toca para reproducir" : artist;
                s.coverUrl = coverUrl == null ? "" : coverUrl;
                s.durationSec = Math.max(0L, durationMs / 1000L);
                s.positionSec = Math.max(0L, positionMs / 1000L);
                s.isPlaying = isPlaying;
                s.isFavorite = isFavorite;
                s.shuffle = shuffle;
                s.repeatMode = (repeatMode == null || repeatMode.isEmpty()) ? "off" : repeatMode;
                s.save(ctx);

                if (artwork != null && !s.coverUrl.isEmpty() && MeloDixWidgetState.loadArtwork(ctx, s.coverUrl) == null) {
                    final Context appCtx = ctx.getApplicationContext();
                    final String urlCopy = s.coverUrl;
                    artPool.execute(() -> {
                        MeloDixWidgetState.saveArtwork(appCtx, urlCopy, artwork);
                        mainHandler.post(() -> updateAll(appCtx));
                    });
                    return;
                }
                updateAll(ctx);
            }

            public static void onArtworkLoaded(Context ctx, String url, Bitmap bmp) {
                if (ctx == null || bmp == null) return;
                final Context appCtx = ctx.getApplicationContext();
                artPool.execute(() -> {
                    MeloDixWidgetState.saveArtwork(appCtx, url, bmp);
                    mainHandler.post(() -> updateAll(appCtx));
                });
            }

            private static void fetchCoverAsync(final Context appCtx, final String urlStr) {
                if (urlStr == null || urlStr.isEmpty() || urlStr.equals(fetchingUrl)) return;
                fetchingUrl = urlStr;
                artPool.execute(() -> {
                    try {
                        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
                        conn.setConnectTimeout(4500);
                        conn.setReadTimeout(4500);
                        conn.setInstanceFollowRedirects(true);
                        if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                            try (InputStream is = conn.getInputStream()) {
                                Bitmap bmp = BitmapFactory.decodeStream(is);
                                if (bmp != null) {
                                    MeloDixWidgetState.saveArtwork(appCtx, urlStr, bmp);
                                    mainHandler.post(() -> updateAll(appCtx));
                                }
                            }
                        }
                        conn.disconnect();
                    } catch (Exception ignored) {
                    } finally {
                        if (urlStr.equals(fetchingUrl)) fetchingUrl = "";
                    }
                });
            }

            public static void updateAll(Context ctx) {
                if (ctx == null) return;
                Context appCtx = ctx.getApplicationContext();
                AppWidgetManager mgr = AppWidgetManager.getInstance(appCtx);
                MeloDixWidgetState state = MeloDixWidgetState.load(appCtx);
                Bitmap art = MeloDixWidgetState.loadArtwork(appCtx, state.coverUrl);

                updateProvider(appCtx, mgr, MeloDixWidgetStudioProvider.class, 1, state, art);
                updateProvider(appCtx, mgr, MeloDixWidgetVinylProvider.class, 2, state, art);
                updateProvider(appCtx, mgr, MeloDixWidgetWaveProvider.class, 3, state, art);
                updateProvider(appCtx, mgr, MeloDixWidgetPulseProvider.class, 4, state, art);
            }

            public static void updateProvider(
                Context ctx,
                AppWidgetManager mgr,
                Class<?> providerCls,
                int style,
                MeloDixWidgetState state,
                Bitmap art
            ) {
                try {
                    int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, providerCls));
                    if (ids == null || ids.length == 0) return;
                    for (int id : ids) {
                        RemoteViews views;
                        if (style == 1) views = buildStudioViews(ctx, state, art);
                        else if (style == 2) views = buildVinylViews(ctx, state, art);
                        else if (style == 3) views = buildWaveViews(ctx, state, art);
                        else views = buildPulseViews(ctx, state, art);
                        mgr.updateAppWidget(id, views);
                    }
                } catch (Exception ignored) {
                }
            }

            private static PendingIntent openAppIntent(Context ctx, int reqCode) {
                Intent i = new Intent(ctx, MainActivity.class);
                i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                return PendingIntent.getActivity(
                    ctx,
                    reqCode,
                    i,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
            }

            private static PendingIntent cmdIntent(Context ctx, String cmd, int reqCode) {
                Intent i = new Intent(ctx, MeloDixWidgetActionReceiver.class);
                i.setAction(ACTION_WIDGET_CMD);
                i.putExtra("cmd", cmd);
                return PendingIntent.getBroadcast(
                    ctx,
                    reqCode,
                    i,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
            }

            private static int waveSeed(MeloDixWidgetState s) {
                int base = s.isPlaying ? (int) (s.positionSec % 1000L) : 3;
                int titleHash = s.title == null ? 0 : Math.abs(s.title.hashCode() % 17);
                return base + titleHash;
            }

            private static void safeTint(RemoteViews v, int viewId, int color) {
                try {
                    v.setInt(viewId, "setColorFilter", color);
                } catch (Exception ignored) {
                }
            }

            public static RemoteViews buildStudioViews(Context ctx, MeloDixWidgetState s, Bitmap art) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_melodix_studio);
                float p = s.progressFraction();
                int seed = waveSeed(s);

                v.setImageViewBitmap(R.id.mx_studio_bg, MeloDixWidgetRenderer.getStudioBackground());
                v.setImageViewBitmap(R.id.mx_studio_cover, MeloDixWidgetRenderer.renderRoundedCover(art, 168, true));
                v.setImageViewBitmap(R.id.mx_studio_wave, MeloDixWidgetRenderer.renderWaveform(260, 56, 36, p, s.isPlaying, seed, true));
                v.setImageViewBitmap(R.id.mx_studio_progress, MeloDixWidgetRenderer.renderProgressBar(320, 20, p));

                v.setTextViewText(R.id.mx_studio_title, s.title);
                v.setTextViewText(R.id.mx_studio_artist, s.artist);
                v.setTextViewText(R.id.mx_studio_time_cur, MeloDixWidgetState.formatTime(s.positionSec));
                v.setTextViewText(R.id.mx_studio_time_dur, MeloDixWidgetState.formatTime(s.durationSec));

                v.setImageViewResource(R.id.mx_studio_btn_play, s.isPlaying ? R.drawable.ic_mx_pause : R.drawable.ic_mx_play);
                v.setImageViewResource(R.id.mx_studio_btn_fav, s.isFavorite ? R.drawable.ic_mx_heart_filled : R.drawable.ic_mx_heart_outline);
                v.setImageViewResource(R.id.mx_studio_btn_repeat, "one".equals(s.repeatMode) ? R.drawable.ic_mx_repeat_one : R.drawable.ic_mx_repeat);

                safeTint(v, R.id.mx_studio_btn_shuffle, s.shuffle ? 0xFF38BDF8 : 0xFFD2CFE6);
                safeTint(v, R.id.mx_studio_btn_repeat, "off".equals(s.repeatMode) ? 0xFFD2CFE6 : 0xFF38BDF8);

                PendingIntent openApp = openAppIntent(ctx, 110);
                v.setOnClickPendingIntent(R.id.mx_studio_cover, openApp);
                v.setOnClickPendingIntent(R.id.mx_studio_info_tap, openApp);
                v.setOnClickPendingIntent(R.id.mx_studio_btn_fav, cmdIntent(ctx, "favorite", 111));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_shuffle, cmdIntent(ctx, "shuffle", 112));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_prev, cmdIntent(ctx, "prev", 113));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_play, cmdIntent(ctx, "toggle", 114));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_next, cmdIntent(ctx, "next", 115));
                v.setOnClickPendingIntent(R.id.mx_studio_btn_repeat, cmdIntent(ctx, "repeat", 116));
                return v;
            }

            public static RemoteViews buildVinylViews(Context ctx, MeloDixWidgetState s, Bitmap art) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_melodix_vinyl);
                float p = s.progressFraction();
                int seed = waveSeed(s);

                v.setImageViewBitmap(R.id.mx_vinyl_bg, MeloDixWidgetRenderer.getVinylBackground());
                v.setImageViewBitmap(R.id.mx_vinyl_disc, MeloDixWidgetRenderer.renderVinylDisc(art, 184, p, s.positionSec, s.isPlaying));
                v.setImageViewBitmap(R.id.mx_vinyl_wave, MeloDixWidgetRenderer.renderWaveform(172, 38, 22, p, s.isPlaying, seed, true));

                v.setTextViewText(R.id.mx_vinyl_title, s.title);
                v.setTextViewText(R.id.mx_vinyl_artist, s.artist);
                v.setImageViewResource(R.id.mx_vinyl_btn_play, s.isPlaying ? R.drawable.ic_mx_pause : R.drawable.ic_mx_play);

                PendingIntent openApp = openAppIntent(ctx, 210);
                v.setOnClickPendingIntent(R.id.mx_vinyl_disc, openApp);
                v.setOnClickPendingIntent(R.id.mx_vinyl_info_tap, openApp);
                v.setOnClickPendingIntent(R.id.mx_vinyl_btn_prev, cmdIntent(ctx, "prev", 211));
                v.setOnClickPendingIntent(R.id.mx_vinyl_btn_play, cmdIntent(ctx, "toggle", 212));
                v.setOnClickPendingIntent(R.id.mx_vinyl_btn_next, cmdIntent(ctx, "next", 213));
                return v;
            }

            public static RemoteViews buildWaveViews(Context ctx, MeloDixWidgetState s, Bitmap art) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_melodix_wave);
                v.setImageViewBitmap(R.id.mx_wave_bg, MeloDixWidgetRenderer.getWaveBackground());
                v.setImageViewBitmap(R.id.mx_wave_cover, MeloDixWidgetRenderer.renderRoundedCover(art, 128, false));

                v.setTextViewText(R.id.mx_wave_title, s.title);
                v.setTextViewText(R.id.mx_wave_artist, s.artist);
                v.setImageViewResource(R.id.mx_wave_btn_play, s.isPlaying ? R.drawable.ic_mx_pause : R.drawable.ic_mx_play);

                PendingIntent openApp = openAppIntent(ctx, 310);
                v.setOnClickPendingIntent(R.id.mx_wave_cover, openApp);
                v.setOnClickPendingIntent(R.id.mx_wave_info_tap, openApp);
                v.setOnClickPendingIntent(R.id.mx_wave_btn_play, cmdIntent(ctx, "toggle", 311));
                return v;
            }

            public static RemoteViews buildPulseViews(Context ctx, MeloDixWidgetState s, Bitmap art) {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_melodix_pulse);
                float p = s.progressFraction();
                int seed = waveSeed(s);

                v.setImageViewBitmap(R.id.mx_pulse_bg, MeloDixWidgetRenderer.getPulseBackground());
                v.setImageViewBitmap(R.id.mx_pulse_bars, MeloDixWidgetRenderer.renderPulseEqualizer(124, s.isPlaying, seed));
                v.setImageViewBitmap(R.id.mx_pulse_progress, MeloDixWidgetRenderer.renderProgressBar(260, 18, p));

                v.setTextViewText(R.id.mx_pulse_title, s.title);
                v.setTextViewText(R.id.mx_pulse_artist, s.artist);
                v.setTextViewText(R.id.mx_pulse_time_cur, MeloDixWidgetState.formatTime(s.positionSec));
                v.setTextViewText(R.id.mx_pulse_time_dur, MeloDixWidgetState.formatTime(s.durationSec));
                v.setImageViewResource(R.id.mx_pulse_btn_fav, s.isFavorite ? R.drawable.ic_mx_heart_filled : R.drawable.ic_mx_heart_outline);

                PendingIntent openApp = openAppIntent(ctx, 410);
                v.setOnClickPendingIntent(R.id.mx_pulse_info_tap, openApp);
                v.setOnClickPendingIntent(R.id.mx_pulse_bars, cmdIntent(ctx, "toggle", 411));
                v.setOnClickPendingIntent(R.id.mx_pulse_btn_fav, cmdIntent(ctx, "favorite", 412));
                return v;
            }
        }
        """,
    )

    write_file(
        os.path.join(java_pkg_dir, "MeloDixWidgetActionReceiver.java"),
        """
        package com.melodix.app;

        import android.content.BroadcastReceiver;
        import android.content.Context;
        import android.content.Intent;

        public class MeloDixWidgetActionReceiver extends BroadcastReceiver {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (context == null || intent == null) return;
                String cmd = intent.getStringExtra("cmd");
                if (cmd == null || cmd.isEmpty()) return;

                if ("toggle".equals(cmd) && MeloDixMediaService.isServiceRunning()) {
                    try {
                        Intent svc = new Intent(context, MeloDixMediaService.class);
                        svc.setAction(MeloDixMediaService.ACTION_MEDIA_COMMAND);
                        svc.putExtra("cmd", "toggle");
                        context.startService(svc);
                        return;
                    } catch (Exception ignored) {
                    }
                }

                if (MeloDixMediaPlugin.hasActiveListener()) {
                    // Instant visual toggle for stateful buttons before JS responds
                    if ("favorite".equals(cmd) || "shuffle".equals(cmd) || "repeat".equals(cmd)) {
                        MeloDixWidgetState s = MeloDixWidgetState.load(context);
                        if ("favorite".equals(cmd)) s.isFavorite = !s.isFavorite;
                        else if ("shuffle".equals(cmd)) s.shuffle = !s.shuffle;
                        else if ("repeat".equals(cmd)) {
                            if ("off".equals(s.repeatMode)) s.repeatMode = "all";
                            else if ("all".equals(s.repeatMode)) s.repeatMode = "one";
                            else s.repeatMode = "off";
                        }
                        s.save(context);
                        MeloDixWidgetUpdater.updateAll(context);
                    }
                    MeloDixMediaPlugin.emitMediaAction(cmd, 0);
                    return;
                }

                // If MeloDix is closed, launch the app so the user can resume listening immediately
                try {
                    Intent launch = new Intent(context, MainActivity.class);
                    launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    launch.putExtra("melodix_widget_action", cmd);
                    context.startActivity(launch);
                } catch (Exception ignored) {
                }
            }
        }
        """,
    )

    providers = [
        ("MeloDixWidgetStudioProvider", 1),
        ("MeloDixWidgetVinylProvider", 2),
        ("MeloDixWidgetWaveProvider", 3),
        ("MeloDixWidgetPulseProvider", 4),
    ]
    for cls_name, style_id in providers:
        write_file(
            os.path.join(java_pkg_dir, f"{cls_name}.java"),
            f"""
            package com.melodix.app;

            import android.appwidget.AppWidgetManager;
            import android.appwidget.AppWidgetProvider;
            import android.content.Context;
            import android.graphics.Bitmap;

            public class {cls_name} extends AppWidgetProvider {{
                @Override
                public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {{
                    MeloDixWidgetState state = MeloDixWidgetState.load(context);
                    Bitmap art = MeloDixWidgetState.loadArtwork(context, state.coverUrl);
                    MeloDixWidgetUpdater.updateProvider(context, appWidgetManager, {cls_name}.class, {style_id}, state, art);
                }}
            }}
            """,
        )


def patch_manifest(manifest_path: str) -> None:
    if not os.path.exists(manifest_path):
        raise FileNotFoundError(f"AndroidManifest.xml not found at {manifest_path}")

    ET.register_namespace("android", "http://schemas.android.com/apk/res/android")
    tree = ET.parse(manifest_path)
    root = tree.getroot()
    ns = "{http://schemas.android.com/apk/res/android}"
    app_el = root.find("application")
    if app_el is None:
        raise RuntimeError("<application> element missing in AndroidManifest.xml")

    existing_receivers = {r.get(ns + "name") for r in app_el.findall("receiver")}

    widget_receivers = [
        (".MeloDixWidgetStudioProvider", "@string/mx_widget_studio_label", "@xml/melodix_widget_studio_info"),
        (".MeloDixWidgetVinylProvider", "@string/mx_widget_vinyl_label", "@xml/melodix_widget_vinyl_info"),
        (".MeloDixWidgetWaveProvider", "@string/mx_widget_wave_label", "@xml/melodix_widget_wave_info"),
        (".MeloDixWidgetPulseProvider", "@string/mx_widget_pulse_label", "@xml/melodix_widget_pulse_info"),
    ]

    for name, label, info_xml in widget_receivers:
        if name in existing_receivers:
            continue
        rec = ET.SubElement(app_el, "receiver")
        rec.set(ns + "name", name)
        rec.set(ns + "label", label)
        rec.set(ns + "exported", "true")

        intent_filter = ET.SubElement(rec, "intent-filter")
        action = ET.SubElement(intent_filter, "action")
        action.set(ns + "name", "android.appwidget.action.APPWIDGET_UPDATE")

        meta = ET.SubElement(rec, "meta-data")
        meta.set(ns + "name", "android.appwidget.provider")
        meta.set(ns + "resource", info_xml)

    if ".MeloDixWidgetActionReceiver" not in existing_receivers:
        act_rec = ET.SubElement(app_el, "receiver")
        act_rec.set(ns + "name", ".MeloDixWidgetActionReceiver")
        act_rec.set(ns + "exported", "false")
        intent_filter = ET.SubElement(act_rec, "intent-filter")
        action = ET.SubElement(intent_filter, "action")
        action.set(ns + "name", "com.melodix.app.WIDGET_CMD")

    tree.write(manifest_path, encoding="utf-8", xml_declaration=True)


def main() -> None:
    android_root = sys.argv[1] if len(sys.argv) > 1 else "android"
    res_dir = os.path.join(android_root, "app", "src", "main", "res")
    java_pkg_dir = os.path.join(android_root, "app", "src", "main", "java", "com", "melodix", "app")
    manifest_path = os.path.join(android_root, "app", "src", "main", "AndroidManifest.xml")

    write_drawables(os.path.join(res_dir, "drawable"))
    write_strings(os.path.join(res_dir, "values"))
    write_widget_info_xml(os.path.join(res_dir, "xml"))
    write_layouts(os.path.join(res_dir, "layout"))
    write_java_classes(java_pkg_dir)
    patch_manifest(manifest_path)

    print("Generated 4 MeloDix Android home-screen widgets (Studio, Vinilo, Onda, Pulso).")


if __name__ == "__main__":
    main()
