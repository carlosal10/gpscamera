# GPS Photo Stamp

A local browser app for adding a GPS map, timestamp, place text, coordinates, and accuracy line to an uploaded photo.

## Run

Start a local web server from this folder, then open the shown localhost URL.

```powershell
node server.js
```

Using `localhost` keeps browser location access available. The Save button uses the browser file picker when supported; otherwise it downloads a JPEG that can be saved into OneDrive, Google Drive, or any synced folder.
