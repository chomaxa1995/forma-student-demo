const typeface = document.querySelector("#typeface");
const size = document.querySelector("#size");
const sizeNumber = document.querySelector("#size-number");
const specimen = document.querySelector("#specimen");

function updatePreview() {
  specimen.dataset.face = typeface.value;
  specimen.style.fontSize = size.value + "px";
  sizeNumber.textContent = size.value;
}

// The home page links directly to each typeface using a URL fragment.
const chosenFace = window.location.hash.slice(1);
if (["serif", "sans", "mono"].includes(chosenFace)) {
  typeface.value = chosenFace;
}

typeface.addEventListener("change", updatePreview);
size.addEventListener("input", updatePreview);
updatePreview();
